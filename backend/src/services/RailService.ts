/**
 * Orchestration between the HTTP layer and a `RailProvider`: every provider
 * call goes through the cache, and endpoints that need several calls are
 * merged here. Inputs are assumed to be validated and normalised (upper-case
 * station codes, real dates) by the HTTP layer.
 *
 * Every cache key names the resource only (train and run, station, PNR, query),
 * never the caller, so one upstream reading serves every user who asks for
 * the same thing, and concurrent requests for it share one call.
 */
import { toBoardRows } from '../domain/board.js';
import type {
  BoardHours,
  BoardType,
  PnrStatus,
  ProviderName,
  Punctuality,
  StationBoard,
  StationRef,
  Train,
  TrainBetween,
  TrainSummary,
} from '../domain/contract.js';
import { AppError, NotRunningError } from '../domain/errors.js';
import type { LonLat, StationBoardData, Timetable } from '../domain/model.js';
import {
  DEFAULT_LIVE_REFRESH,
  currentRunDate,
  liveReadingDue,
  liveReadingTtl,
  pnrJourneyEnd,
  pnrStatusSignature,
  pnrTtl,
  runsOn,
  type LiveRefreshPolicy,
} from '../domain/refresh.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, parseIsoToMs, type Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import {
  callSourced,
  type Capability,
  type CapabilityArgs,
  type CapabilityResult,
  type RailProvider,
  type Sourced,
} from '../providers/RailProvider.js';
import { assembleTrain, readingTimeOf } from './assembleTrain.js';
import { CachedFetcher, type Fetched } from './CachedFetcher.js';
import type { Cache } from './cache.js';

/** How long each kind of answer stays fresh. Live status and PNRs have their own rules (`domain/refresh.ts`). */
export const TTL = {
  stationBoard: 5 * MINUTE_MS,
  schedule: 24 * HOUR_MS,
  between: 24 * HOUR_MS,
  route: 7 * DAY_MS,
  formation: 7 * DAY_MS,
  search: 24 * HOUR_MS,
  punctuality: 24 * HOUR_MS,
  disruptions: 6 * HOUR_MS,
} as const;

/** The board is always read for the widest window and narrowed here, so 2, 4 and 8 h share one reading. */
const BOARD_READ_HOURS: BoardHours = 8;

/** A payload plus where it came from, ready to be wrapped in the response envelope. */
export interface ServiceResult<T> {
  data: T;
  /** Epoch ms of the provider fetch behind the data. */
  fetchedAt: number;
  /** Epoch ms of the real reading behind the data (a train's live reading; else `fetchedAt`). */
  readingAt: number;
  /** True when no provider call was made for this response. */
  cached: boolean;
  /** True when any part of the data is past its TTL. */
  stale: boolean;
  /** The provider that answered (for a train: the one behind `fetchedAt`). */
  source: ProviderName;
}

/**
 * Told about every train the service assembles with a live reading and every
 * station board it reads, cached or not (the station delay stats feed on
 * them, so they cost no upstream request). Must not throw; if it does, the
 * answer goes out regardless.
 */
export interface RailObserver {
  recordTrain(train: Train): void;
  recordBoard(board: StationBoardData): void;
}

export interface RailServiceOptions {
  provider: RailProvider;
  cache: Cache;
  clock: Clock;
  logger?: Logger;
  /** Overrides for `TTL`. */
  ttl?: Partial<Record<keyof typeof TTL, number>>;
  /** When live readings are taken; see `domain/refresh.ts`. */
  liveRefresh?: Partial<LiveRefreshPolicy>;
  /** Ask for PNR confirmation chances (default false: they are per user and costly). */
  pnrPrediction?: boolean;
  /** Sees assembled trains and station boards (station delay stats). */
  observer?: RailObserver;
}

const result = <T, U>(fetched: Fetched<Sourced<T>>, data: U): ServiceResult<U> => ({
  data,
  fetchedAt: fetched.fetchedAt,
  readingAt: fetched.fetchedAt,
  cached: fetched.cached,
  stale: fetched.stale,
  source: fetched.value.source,
});

/** Value of a sourced fetch, or `null` when the optional part could not be had. */
const valueOf = <T>(fetched: Fetched<Sourced<T>> | null): T | null => fetched?.value.value ?? null;

export class RailService {
  private readonly provider: RailProvider;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly fetcher: CachedFetcher;
  private readonly ttl: Record<keyof typeof TTL, number>;
  private readonly liveRefresh: LiveRefreshPolicy;
  private readonly pnrPrediction: boolean;
  private readonly observer: RailObserver | undefined;

  constructor(options: RailServiceOptions) {
    this.observer = options.observer;
    this.ttl = { ...TTL, ...options.ttl };
    this.liveRefresh = { ...DEFAULT_LIVE_REFRESH, ...options.liveRefresh };
    this.pnrPrediction = options.pnrPrediction ?? false;
    this.provider = options.provider;
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.fetcher = new CachedFetcher({
      cache: options.cache,
      clock: options.clock,
      maxTtlMs: options.provider.maxCacheTtlMs,
    });
  }

  /** A loader for the cache: one provider capability, remembering who answered. */
  private load<K extends Capability>(capability: K, ...args: CapabilityArgs<K>): () => Promise<Sourced<CapabilityResult<K>>> {
    return () => callSourced(this.provider, capability, ...args);
  }

  async searchTrains(query: string): Promise<ServiceResult<TrainSummary[]>> {
    const q = query.trim().toLowerCase();
    const fetched = await this.fetcher.fetch(`search:trains:${q}`, this.ttl.search, this.load('searchTrains', q));
    return result(fetched, fetched.value.value);
  }

  async searchStations(query: string): Promise<ServiceResult<StationRef[]>> {
    const q = query.trim().toLowerCase();
    const fetched = await this.fetcher.fetch(`search:stations:${q}`, this.ttl.search, this.load('searchStations', q));
    return result(fetched, fetched.value.value);
  }

  /**
   * One train on one journey date: timetable, track geometry, live status and
   * formation merged. Only the timetable is essential; if any of the others
   * cannot be had, the response degrades (stop coordinates as the route,
   * `live: null`, `formation: []`) instead of failing.
   *
   * Without `date` the run on the way (or the next to leave) is chosen from the
   * timetable, so dated and undated requests share one reading. Live status is
   * read only from shortly before departure until the run is over, at most once
   * per refresh interval for everyone, and projected to now in between.
   *
   * `extras: false` (the push watcher) asks only for the timetable and the live
   * reading; track geometry and formation are used when cached but never fetched.
   */
  async getTrain(trainNumber: string, date?: string, options: { extras?: boolean } = {}): Promise<ServiceResult<Train>> {
    const extras = options.extras ?? true;
    const timetableFetch = await this.fetchTimetable(trainNumber);
    const timetable = timetableFetch.value.value;
    // A weekly train asked for on a day it doesn't leave has no run that day.
    if (date !== undefined && !runsOn(timetable, date)) {
      const days = (timetable.runningDays ?? []).map((day) => day.charAt(0) + day.slice(1).toLowerCase());
      throw new NotRunningError(`This train does not run on that day. It leaves on ${days.join(', ')}.`);
    }
    const now = this.clock.now();
    const liveKeyOf = (day: string): string => `live:${trainNumber}:${day}`;
    const cachedReading = (day: string) => this.fetcher.peek<Sourced<CapabilityResult<'getLiveStatus'>>>(liveKeyOf(day));
    const journeyDate =
      date ?? currentRunDate(timetable, now, this.liveRefresh.leadMs, (day) => valueOf(cachedReading(day)));
    const liveKey = liveKeyOf(journeyDate);

    const [geometry, live, formation] = await Promise.all([
      extras
        ? this.optional(`route:${trainNumber}`, this.ttl.route, this.load('getRouteGeometry', trainNumber))
        : this.fetcher.peek<Sourced<LonLat[]>>(`route:${trainNumber}`),
      liveReadingDue(timetable, journeyDate, now, this.liveRefresh)
        ? this.optional(
            liveKey,
            (reading: Sourced<CapabilityResult<'getLiveStatus'>>) =>
              liveReadingTtl(timetable, journeyDate, reading.value, this.clock.now(), this.liveRefresh),
            this.load('getLiveStatus', trainNumber, journeyDate),
          )
        : // Outside the window no request is made, but the last reading of the run is still used.
          cachedReading(journeyDate),
      timetable.formation.length > 0
        ? null
        : extras
          ? this.optional(`formation:${trainNumber}`, this.ttl.formation, this.load('getFormation', trainNumber))
          : this.fetcher.peek<Sourced<string[]>>(`formation:${trainNumber}`),
    ]);

    // A snapshot of a different run than the one asked for says nothing about this one.
    const liveValue = valueOf(live);
    const snapshot = liveValue && liveValue.startDate === journeyDate ? liveValue : null;

    const data = assembleTrain({
      timetable,
      date: journeyDate,
      live: snapshot,
      geometry: valueOf(geometry) ?? [],
      formation: timetable.formation.length > 0 ? timetable.formation : (valueOf(formation) ?? []),
      nowMs: now,
      liveFetchedAtMs: live?.fetchedAt ?? now,
    });

    if (snapshot) this.observe((observer) => observer.recordTrain(data));

    const parts: Fetched<unknown>[] = [timetableFetch, geometry, live, formation].filter((part) => part !== null);
    // The live part is what changes; when there is none, the timetable dates the response.
    const dating = snapshot && live ? live : timetableFetch;
    return {
      data,
      fetchedAt: dating.fetchedAt,
      readingAt: snapshot && live ? readingTimeOf(snapshot, live.fetchedAt) : timetableFetch.fetchedAt,
      cached: parts.every((part) => part.cached),
      stale: parts.some((part) => part.stale),
      source: dating.value.source,
    };
  }

  /** The date-independent timetable, cached 24 h under the same key `getTrain` uses. */
  async getTimetable(trainNumber: string): Promise<Timetable> {
    return (await this.fetchTimetable(trainNumber)).value.value;
  }

  private fetchTimetable(trainNumber: string): Promise<Fetched<Sourced<Timetable>>> {
    return this.fetcher.fetch(`timetable:${trainNumber}`, this.ttl.schedule, this.load('getTimetable', trainNumber));
  }

  /**
   * PNR status, kept 30 min while the chart is open, until the journey ends
   * once it is prepared, and never asked again after the journey. The
   * confirmation chance (off by default) is asked only when some passenger is
   * not confirmed, and again only when a passenger's status changes.
   */
  async getPnr(pnr: string): Promise<ServiceResult<PnrStatus>> {
    const status = await this.fetcher.fetch(
      `pnr:${pnr}`,
      (value: Sourced<PnrStatus>) => pnrTtl(value.value, this.clock.now()),
      this.load('getPnrStatus', pnr),
    );
    const allConfirmed = status.value.value.passengers.every((passenger) => passenger.confirmed);
    const end = pnrJourneyEnd(status.value.value);
    const journeyOver = this.clock.now() >= end;
    if (allConfirmed || journeyOver || !this.pnrPrediction) return result(status, { ...status.value.value, confirmationChance: null });

    const prediction = await this.optional(
      `pnr-prediction:${pnr}:${pnrStatusSignature(status.value.value)}`,
      end - this.clock.now(),
      this.load('getPnrPrediction', pnr),
    );
    return {
      data: { ...status.value.value, confirmationChance: valueOf(prediction) },
      fetchedAt: status.fetchedAt,
      readingAt: status.fetchedAt,
      cached: status.cached && (prediction?.cached ?? true),
      stale: status.stale || (prediction?.stale ?? false),
      source: status.value.source,
    };
  }

  /**
   * Departures or arrivals at a station in the next `hours`. One cached
   * provider call (the widest window) serves both views and every window.
   */
  async getStationBoard(stationCode: string, type: BoardType, hours: BoardHours): Promise<ServiceResult<StationBoard>> {
    const fetched = await this.fetcher.fetch(
      `board:${stationCode}`,
      this.ttl.stationBoard,
      this.load('getStationBoard', stationCode, BOARD_READ_HOURS),
    );
    const board = fetched.value.value;
    this.observe((observer) => observer.recordBoard(board));
    const entries = withinHours(board.entries, this.clock.now(), hours);
    return result(fetched, { station: board.station, rows: toBoardRows(entries, type) });
  }

  async getTrainsBetween(from: string, to: string, date: string): Promise<ServiceResult<TrainBetween[]>> {
    const fetched = await this.fetcher.fetch(
      `between:${from}:${to}:${date}`,
      this.ttl.between,
      this.load('getTrainsBetween', from, to, date),
    );
    return result(fetched, fetched.value.value);
  }

  /**
   * Punctuality of a train plus its current disruptions. The disruption list
   * covers the whole network, so one cached call serves every train; if it
   * cannot be had, `disruptions` is empty.
   */
  async getPunctuality(trainNumber: string): Promise<ServiceResult<Punctuality>> {
    const [stats, disruptions] = await Promise.all([
      this.fetcher.fetch(`punctuality:${trainNumber}`, this.ttl.punctuality, this.load('getPunctuality', trainNumber)),
      this.optional('disruptions', this.ttl.disruptions, this.load('getDisruptions')),
    ]);
    return {
      data: {
        ...stats.value.value,
        disruptions: (valueOf(disruptions) ?? [])
          .filter((disruption) => disruption.trainNumber === trainNumber)
          .map(({ title, detail }) => ({ title, detail })),
      },
      fetchedAt: stats.fetchedAt,
      readingAt: stats.fetchedAt,
      cached: stats.cached && (disruptions?.cached ?? true),
      stale: stats.stale || (disruptions?.stale ?? false),
      source: stats.value.source,
    };
  }

  /** Hands data to the observer; its failure never fails the request. */
  private observe(tell: (observer: RailObserver) => void): void {
    if (!this.observer) return;
    try {
      tell(this.observer);
    } catch (error) {
      this.logger.warn({ err: (error as Error).message }, 'rail observer failed');
    }
  }

  /** A cached provider call whose failure is tolerated: expected errors become `null`. */
  private async optional<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<Fetched<T> | null> {
    try {
      return await this.fetcher.fetch(key, ttl, load);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      // Keys can contain a PNR, so only the kind of data is logged.
      this.logger.debug({ part: key.split(':')[0], code: error.code }, 'optional data unavailable');
      return null;
    }
  }
}

/** Board entries calling within `hours` from now (by expected, else scheduled time). */
function withinHours(entries: StationBoardData['entries'], nowMs: number, hours: BoardHours): StationBoardData['entries'] {
  const until = nowMs + hours * HOUR_MS;
  return entries.filter((entry) => {
    const times = [
      entry.expectedArrival ?? entry.scheduledArrival,
      entry.expectedDeparture ?? entry.scheduledDeparture,
    ]
      .map(parseIsoToMs)
      .filter((ms): ms is number => ms !== null);
    return times.length === 0 || Math.min(...times) <= until;
  });
}
