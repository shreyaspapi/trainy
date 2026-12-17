/**
 * Station delay stats, like an airport delay board: how late departures and
 * arrivals have been at each station lately.
 *
 * No upstream request is ever made for this. The upstream quotas are monthly
 * and small, so the stats come only from data the server fetches anyway: every
 * train it assembles with a live reading (for the app or the push watcher)
 * and every station board. Each arrival or departure seen there becomes an
 * observation; a later sighting of the same one (station, train, scheduled
 * date, arrival or departure) replaces it. Only events that have happened or
 * are due (the scheduled or expected time has come) are recorded, so a
 * prediction hours ahead never counts.
 *
 * Observations are kept for 36 hours, at most `maxEntries` (oldest dropped
 * first), in memory, and written to the repository at most once a minute and
 * when the server stops. So the stats cover the trains and stations Trainy's
 * users look at, not the whole network.
 */
import type {
  DelaySummary,
  RunningTrain,
  StationDelay,
  StationRegion,
  StationSeverity,
  StationStats,
  StatsRegion,
  StatsWindow,
  Train,
} from '../domain/contract.js';
import type { StationBoardData } from '../domain/model.js';
import { HOUR_MS, MINUTE_MS, istDateOf, istMidnightMs, parseIsoToMs, toIstIso, type Clock } from '../domain/time.js';
import { directoryStation, knownStationName } from '../data/directory.js';
import { regionOf } from '../data/regions.js';
import { silentLogger, type Logger } from '../logger.js';
import type { RailObserver } from '../services/RailService.js';
import type { StationInfo, StationObservation, StationStatsRepository } from './StationStatsRepository.js';

export const STATS_RETENTION_MS = 36 * HOUR_MS;
export const STATS_MAX_ENTRIES = 50_000;
/** A train within this of its scheduled time is on time. */
export const ON_TIME_MINUTES = 15;
/** A station needs at least this many observations in the window to be listed. */
export const MIN_OBSERVATIONS = 3;
/** The same train run or station board is recorded at most this often. */
const RECORD_EVERY_MS = MINUTE_MS;
const PERSIST_DELAY_MS = MINUTE_MS;
const POSITION_TTL_MS = 20 * MINUTE_MS;

export interface StationStatsOptions {
  repository: StationStatsRepository;
  clock: Clock;
  logger?: Logger;
  maxEntries?: number;
  /** How long after the first change a snapshot is written; 0 writes at once. */
  persistDelayMs?: number;
}

/** Severity thresholds (see `severityOf`). */
const SEVERITY_RANK: Record<StationSeverity, number> = { major: 0, minor: 1, good: 2 };

const observationKey = (o: Pick<StationObservation, 'station' | 'trainNumber' | 'date' | 'kind'>): string =>
  `${o.station}|${o.trainNumber}|${o.date}|${o.kind}`;

/** `major`: average delay 45 min or more, under half on time, or 10% or more cancelled; `minor`: 20 min or more, or under 75% on time. */
export function severityOf(summary: DelaySummary | null): StationSeverity {
  if (summary === null) return 'good';
  if (summary.averageDelayMinutes >= 45 || summary.onTimePercent < 50 || summary.cancelledPercent >= 10) return 'major';
  if (summary.averageDelayMinutes >= 20 || summary.onTimePercent < 75) return 'minor';
  return 'good';
}

function summarise(observations: readonly StationObservation[]): DelaySummary | null {
  if (observations.length === 0) return null;
  const ran = observations.filter((o) => !o.cancelled);
  const cancelled = observations.length - ran.length;
  const onTime = ran.filter((o) => o.delayMinutes <= ON_TIME_MINUTES).length;
  const totalDelay = ran.reduce((sum, o) => sum + o.delayMinutes, 0);
  return {
    count: observations.length,
    onTimePercent: ran.length === 0 ? 0 : Math.round((100 * onTime) / ran.length),
    averageDelayMinutes: ran.length === 0 ? 0 : Math.round(totalDelay / ran.length),
    cancelledPercent: Math.round((100 * cancelled) / observations.length),
  };
}

/** Minutes late from a scheduled and an actual or expected time; early is 0. */
const lateBy = (scheduledMs: number, actualMs: number): number => Math.max(0, Math.round((actualMs - scheduledMs) / MINUTE_MS));

export class StationStatsService implements RailObserver {
  private readonly repository: StationStatsRepository;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly maxEntries: number;
  private readonly persistDelayMs: number;
  private readonly observations = new Map<string, StationObservation>();
  private readonly positions = new Map<string, RunningTrain>();
  private readonly stations = new Map<string, StationInfo>();
  /** When each train run or board was last recorded. */
  private readonly recordedAt = new Map<string, number>();
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: StationStatsOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.maxEntries = Math.max(1, options.maxEntries ?? STATS_MAX_ENTRIES);
    this.persistDelayMs = options.persistDelayMs ?? PERSIST_DELAY_MS;
    const saved = this.repository.load();
    const oldest = this.clock.now() - STATS_RETENTION_MS;
    for (const observation of saved.observations) {
      if (observation.at >= oldest) this.observations.set(observationKey(observation), observation);
    }
    for (const [code, info] of Object.entries(saved.stations)) this.stations.set(code, info);
    this.trim();
  }

  /** Observations held now (for tests and logs). */
  get size(): number {
    return this.observations.size;
  }

  /**
   * Records the arrivals and departures of a train assembled with a live
   * reading. Trains without one say nothing about delays and are ignored.
   */
  recordTrain(train: Train): void {
    if (train.live === null) return;
    const now = this.clock.now();
    this.recordPosition(train, now);
    if (!this.due(`train:${train.number}:${train.date}`, now)) return;
    const cancelled = train.live.status === 'cancelled';
    for (const stop of train.stops) {
      this.learn(stop.code, { name: stop.name, lat: stop.lat, lon: stop.lon });
      this.observe(now, stop.code, train.number, 'arr', stop.scheduledArrival, stop.expectedArrival, null, cancelled);
      this.observe(now, stop.code, train.number, 'dep', stop.scheduledDeparture, stop.expectedDeparture, null, cancelled);
    }
  }

  /** In memory only. Projection of an old reading must never extend its lifetime. */
  private recordPosition({ number, name, date, live }: Train, now: number): void {
    const key = `${number}:${date}`;
    this.positions.delete(key);
    if (!live || live.status !== 'running' || live.lat === null || live.lon === null) return;
    const age = now - (parseIsoToMs(live.updatedAt) ?? 0);
    if (!(age >= -MINUTE_MS && age < POSITION_TTL_MS)) return;
    if (live.lat < 6 || live.lat > 37.5 || live.lon < 68 || live.lon > 98) return;
    this.positions.set(key, { number, name, date, live: { ...live, status: 'running', lat: live.lat, lon: live.lon } });
    if (this.positions.size > 500) this.positions.delete(this.positions.keys().next().value!);
  }

  runningTrains(): RunningTrain[] {
    const cutoff = this.clock.now() - POSITION_TTL_MS;
    for (const [key, train] of this.positions) {
      if ((parseIsoToMs(train.live.updatedAt) ?? 0) <= cutoff) this.positions.delete(key);
    }
    return [...this.positions.values()];
  }

  /** Records the rows of a station board, delayed and cancelled alike. */
  recordBoard(board: StationBoardData): void {
    const now = this.clock.now();
    const code = board.station.code;
    if (!this.due(`board:${code}`, now)) return;
    const known = this.stations.get(code);
    this.learn(code, { name: board.station.name, lat: known?.lat ?? null, lon: known?.lon ?? null });
    for (const entry of board.entries) {
      const cancelled = entry.state === 'cancelled';
      this.observe(now, code, entry.trainNumber, 'arr', entry.scheduledArrival, entry.expectedArrival, entry.delayMinutes, cancelled);
      this.observe(now, code, entry.trainNumber, 'dep', entry.scheduledDeparture, entry.expectedDeparture, entry.delayMinutes, cancelled);
    }
  }

  /**
   * The delay board: stations with at least three observations in the
   * window, in `region` (`all` for every one), worst first, then busiest.
   */
  stats(window: StatsWindow, region: StatsRegion): StationStats {
    const now = this.clock.now();
    const start = window === '3h' ? now - 3 * HOUR_MS : istMidnightMs(istDateOf(now));
    const byStation = new Map<string, StationObservation[]>();
    for (const observation of this.observations.values()) {
      if (observation.at < start) continue;
      const list = byStation.get(observation.station);
      if (list) list.push(observation);
      else byStation.set(observation.station, [observation]);
    }

    const stations: Array<StationDelay & { total: number }> = [];
    for (const [code, list] of byStation) {
      if (list.length < MIN_OBSERVATIONS) continue;
      const info = this.stations.get(code);
      // Boards carry no coordinates; the station directory fills them in.
      const listed = info?.lat != null && info.lon != null ? null : directoryStation(code);
      const lat = info?.lat ?? listed?.lat ?? null;
      const lon = info?.lon ?? listed?.lon ?? null;
      const stationRegion: StationRegion | null = regionOf(code, lat, lon);
      if (region !== 'all' && stationRegion !== region) continue;
      const departures = summarise(list.filter((o) => o.kind === 'dep'));
      const arrivals = summarise(list.filter((o) => o.kind === 'arr'));
      const severity = [severityOf(departures), severityOf(arrivals)].sort((a, b) => SEVERITY_RANK[a] - SEVERITY_RANK[b])[0] ?? 'good';
      stations.push({
        code,
        name: info?.name ?? knownStationName(code) ?? code,
        region: stationRegion,
        lat,
        lon,
        departures,
        arrivals,
        severity,
        total: list.length,
      });
    }
    stations.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.total - a.total || a.code.localeCompare(b.code));
    return {
      window,
      region,
      generatedAt: toIstIso(now),
      stations: stations.map(({ total: _total, ...station }) => station),
    };
  }

  /** Writes a snapshot now if anything changed since the last one. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    this.prune(this.clock.now());
    const observations = [...this.observations.values()];
    const referenced = new Set(observations.map((o) => o.station));
    const stations: Record<string, StationInfo> = {};
    for (const [code, info] of this.stations) if (referenced.has(code)) stations[code] = info;
    try {
      this.repository.save({ observations, stations });
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'station stats could not be saved');
    }
  }

  /** Writes what is pending; called when the server stops. */
  close(): void {
    this.flush();
  }

  /** One arrival or departure, if it has happened or is due, with a known delay (or cancelled). */
  private observe(
    now: number,
    station: string,
    trainNumber: string,
    kind: 'arr' | 'dep',
    scheduled: string | null,
    expected: string | null,
    reportedDelay: number | null,
    cancelled: boolean,
  ): void {
    const scheduledMs = parseIsoToMs(scheduled);
    if (scheduledMs === null) return;
    const expectedMs = parseIsoToMs(expected);
    const at = cancelled ? scheduledMs : (expectedMs ?? scheduledMs);
    // Not yet due: a prediction, not an observation.
    if (Math.min(scheduledMs, at) > now) return;
    if (at < now - STATS_RETENTION_MS) return;
    let delayMinutes = 0;
    if (!cancelled) {
      if (expectedMs !== null) delayMinutes = lateBy(scheduledMs, expectedMs);
      else if (reportedDelay !== null) delayMinutes = Math.max(0, Math.round(reportedDelay));
      else return;
    }
    const observation: StationObservation = { station, trainNumber, date: istDateOf(scheduledMs), kind, delayMinutes, cancelled, at };
    const key = observationKey(observation);
    // Re-inserted, so the map's order stays oldest-seen first.
    this.observations.delete(key);
    this.observations.set(key, observation);
    this.changed();
  }

  private learn(code: string, info: StationInfo): void {
    const before = this.stations.get(code);
    const merged: StationInfo = { name: info.name, lat: info.lat ?? before?.lat ?? null, lon: info.lon ?? before?.lon ?? null };
    if (before && before.name === merged.name && before.lat === merged.lat && before.lon === merged.lon) return;
    this.stations.set(code, merged);
  }

  /** True (and remembered) when `key` was not recorded in the last minute. */
  private due(key: string, now: number): boolean {
    const last = this.recordedAt.get(key);
    if (last !== undefined && now - last < RECORD_EVERY_MS) return false;
    this.recordedAt.set(key, now);
    if (this.recordedAt.size > 10_000) {
      for (const [other, at] of this.recordedAt) if (now - at >= RECORD_EVERY_MS) this.recordedAt.delete(other);
    }
    return true;
  }

  private changed(): void {
    this.trim();
    this.dirty = true;
    if (this.persistDelayMs <= 0) {
      this.flush();
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.persistDelayMs);
    this.timer.unref?.();
  }

  /** Drops observations older than 36 h. */
  private prune(now: number): void {
    const oldest = now - STATS_RETENTION_MS;
    for (const [key, observation] of this.observations) if (observation.at < oldest) this.observations.delete(key);
  }

  /** Keeps at most `maxEntries`: expired ones go first, then the oldest by time, down to 90%. */
  private trim(): void {
    if (this.observations.size <= this.maxEntries) return;
    this.prune(this.clock.now());
    if (this.observations.size <= this.maxEntries) return;
    const keep = Math.max(1, Math.floor(this.maxEntries * 0.9));
    const oldestFirst = [...this.observations.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [key] of oldestFirst.slice(0, oldestFirst.length - keep)) this.observations.delete(key);
  }
}
