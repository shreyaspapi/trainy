/**
 * A RailProvider that needs no network and no API key. It is the default when
 * `RAILRADAR_API_KEY` is not set, so the whole system works end to end.
 *
 * All times are generated relative to the injected clock: train 12951 always
 * left Mumbai 5 h 10 min ago, 12302 always leaves in a day and 18 hours.
 * Every other train named on its boards, in its "between" lists and in the
 * search directory has a simple daily timetable (`services.ts`), so each can
 * be opened. Anything else (other trains, PNRs, stations) is `NotFoundError`.
 */
import { STATIONS, TRAINS, knownStationName, stationRefFor } from '../../data/directory.js';
import type { BoardHours, PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import { NotFoundError } from '../../domain/errors.js';
import type {
  BoardEntry,
  LiveSnapshot,
  LonLat,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TrainDisruption,
} from '../../domain/model.js';
import { classNameFor } from '../../domain/pnr.js';
import {
  MINUTE_MS,
  addDays,
  floorToMinute,
  istDateOf,
  istMinuteOfDay,
  offsetToMs,
  parseClockTime,
  toIstIso,
  type Clock,
} from '../../domain/time.js';
import type { RailProvider } from '../RailProvider.js';
import {
  SAMPLE_BOARDS,
  SAMPLE_CONNECTIONS,
  SAMPLE_DISRUPTIONS,
  SAMPLE_PNRS,
  SAMPLE_TRAINS,
  stationOf,
  type SampleBoardCall,
  type SampleTrain,
} from './data.js';
import { SERVICE_TRAINS } from './services.js';

/** Every train that can be opened, by number. The hand-written ones win. */
const TRAINS_BY_NUMBER: ReadonlyMap<string, SampleTrain> = new Map(
  [...SERVICE_TRAINS, ...SAMPLE_TRAINS].map((train) => [train.number, train]),
);

/** Numbers of all trains the sample provider can serve. */
export const SAMPLE_TRAIN_NUMBERS: readonly string[] = [...TRAINS_BY_NUMBER.keys()].sort();

const SEARCH_LIMIT = 10;

/** Items whose key starts with the query come first, then the rest of the matches. */
function search<T>(items: readonly T[], query: string, keys: (item: T) => string[]): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  const prefix: T[] = [];
  const inner: T[] = [];
  for (const item of items) {
    const haystacks = keys(item).map((key) => key.toLowerCase());
    if (haystacks.some((key) => key.startsWith(needle))) prefix.push(item);
    else if (haystacks.some((key) => key.includes(needle))) inner.push(item);
  }
  return [...prefix, ...inner].slice(0, SEARCH_LIMIT);
}

export class SampleProvider implements RailProvider {
  readonly name = 'sample' as const;

  /** The data moves with the clock, so nothing may be cached for long. */
  readonly maxCacheTtlMs = 30_000;

  constructor(private readonly clock: Clock) {}

  async searchTrains(query: string): Promise<TrainSummary[]> {
    return search(TRAINS, query, (train) => [train.number, train.name]).map((train) => ({ ...train }));
  }

  async searchStations(query: string): Promise<StationRef[]> {
    return search(STATIONS, query, (station) => [station.code, station.name]).map((station) => ({ ...station }));
  }

  async getTimetable(trainNumber: string): Promise<Timetable> {
    const train = this.train(trainNumber);
    const base = istMinuteOfDay(this.departureMs(train));
    const first = train.stops[0]!;
    const last = train.stops[train.stops.length - 1]!;
    return {
      number: train.number,
      name: train.name,
      from: stationOf(first),
      to: stationOf(last),
      distanceKm: last.km,
      durationMinutes: last.minutes,
      stops: train.stops.map((s, index) => ({
        code: s.code,
        name: s.name,
        lat: s.lat,
        lon: s.lon,
        distanceKm: s.km,
        arrivalOffsetMinutes: index === 0 ? null : base + s.minutes,
        departureOffsetMinutes: index === train.stops.length - 1 ? null : base + s.minutes,
        platform: s.platform,
        ...(s.passing
          ? { passing: s.passing.map((p) => ({ code: p.code, name: p.name, lat: p.lat, lon: p.lon, distanceKm: p.km })) }
          : {}),
      })),
      formation: [...train.formation],
    };
  }

  async getRouteGeometry(trainNumber: string): Promise<LonLat[]> {
    return this.train(trainNumber).route.map(([lon, lat]): LonLat => [lon, lat]);
  }

  async getLiveStatus(trainNumber: string, date?: string): Promise<LiveSnapshot | null> {
    const train = this.train(trainNumber);
    const now = this.clock.now();
    // A daily train has a run on every date; a one-off train only the generated one.
    const departureMs =
      date !== undefined && train.departsAt !== undefined
        ? offsetToMs(date, parseClockTime(train.departsAt) ?? 0)
        : this.departureMs(train);
    const startDate = istDateOf(departureMs);
    if (date !== undefined && date !== startDate) return null;

    const first = train.stops[0]!;
    const last = train.stops[train.stops.length - 1]!;
    const elapsedMinutes = (now - departureMs) / MINUTE_MS;
    const base = { startDate, delayMinutes: 0, updatedAt: toIstIso(now), stops: [] };

    if (elapsedMinutes < 0) {
      return {
        ...base,
        status: 'not_started',
        lat: first.lat,
        lon: first.lon,
        speedKmh: null,
        lastStationCode: first.code,
        nextStationCode: first.code,
        description: `Yet to depart ${first.name}`,
      };
    }
    if (elapsedMinutes >= last.minutes) {
      return {
        ...base,
        status: 'arrived',
        lat: last.lat,
        lon: last.lon,
        speedKmh: null,
        lastStationCode: last.code,
        nextStationCode: last.code,
        description: `Arrived at ${last.name}`,
      };
    }

    const nextIndex = train.stops.findIndex((s) => s.minutes > elapsedMinutes);
    const next = train.stops[nextIndex] ?? last;
    const previous = train.stops[nextIndex - 1] ?? first;
    // Without a hand-placed position the train is put between the two stops,
    // as far along as the time since the last one says.
    const legMinutes = Math.max(1, next.minutes - previous.minutes);
    const done = Math.min(1, Math.max(0, (elapsedMinutes - previous.minutes) / legMinutes));
    const between = (from: number, to: number): number => Math.round((from + (to - from) * done) * 1000) / 1000;
    return {
      ...base,
      status: 'running',
      lat: train.position?.lat ?? between(previous.lat, next.lat),
      lon: train.position?.lon ?? between(previous.lon, next.lon),
      speedKmh: train.position?.speedKmh ?? Math.round(((next.km - previous.km) / legMinutes) * 60),
      lastStationCode: previous.code,
      nextStationCode: next.code,
      description: train.position?.description ?? `Between ${previous.name} and ${next.name}`,
    };
  }

  async getFormation(trainNumber: string): Promise<string[]> {
    return [...this.train(trainNumber).formation];
  }

  async getPnrStatus(pnr: string): Promise<PnrStatus> {
    const ticket = SAMPLE_PNRS.find((candidate) => candidate.pnr === pnr);
    if (!ticket) throw new NotFoundError('No booking was found for that PNR.');
    const train = this.train(ticket.trainNumber);
    const from = stationOf(train.stops[0]!);
    const to = stationOf(train.stops[train.stops.length - 1]!);
    return {
      pnr: ticket.pnr,
      trainNumber: train.number,
      trainName: train.name,
      date: istDateOf(this.departureMs(train)),
      from,
      to,
      boarding: { ...from },
      classCode: ticket.classCode,
      className: classNameFor(ticket.classCode),
      chartPrepared: ticket.chartPrepared,
      fare: ticket.fare,
      passengers: ticket.passengers.map((passenger, index) => ({
        index: index + 1,
        bookingStatus: passenger.bookingStatus,
        currentStatus: passenger.currentStatus,
        coach: passenger.coach,
        berth: passenger.berth,
        berthType: passenger.berthType,
        confirmed: passenger.currentStatus.startsWith('CNF'),
      })),
      confirmationChance: null,
    };
  }

  async getPnrPrediction(pnr: string): Promise<number | null> {
    const ticket = SAMPLE_PNRS.find((candidate) => candidate.pnr === pnr);
    if (!ticket) throw new NotFoundError('No booking was found for that PNR.');
    return ticket.confirmationChance;
  }

  async getStationBoard(stationCode: string, hours: BoardHours): Promise<StationBoardData> {
    const code = stationCode.toUpperCase();
    const board = SAMPLE_BOARDS[code];
    if (!board) throw new NotFoundError('That station was not found.');
    const now = floorToMinute(this.clock.now());
    const withinWindow = (c: SampleBoardCall): boolean => c.inMinutes <= hours * 60;

    const entry = (c: SampleBoardCall, kind: 'departure' | 'arrival'): BoardEntry => {
      const scheduled = toIstIso(now + c.inMinutes * MINUTE_MS);
      const cancelled = c.state === 'cancelled';
      const expected = cancelled ? null : toIstIso(now + (c.inMinutes + c.delayMinutes) * MINUTE_MS);
      return {
        trainNumber: c.trainNumber,
        trainName: c.trainName,
        origin: stationRefFor(c.origin),
        destination: stationRefFor(c.destination),
        platform: c.platform,
        state: c.state,
        scheduledArrival: kind === 'arrival' ? scheduled : null,
        scheduledDeparture: kind === 'departure' ? scheduled : null,
        expectedArrival: kind === 'arrival' ? expected : null,
        expectedDeparture: kind === 'departure' ? expected : null,
        delayMinutes: cancelled ? null : c.delayMinutes,
      };
    };

    return {
      station: stationRefFor(code),
      entries: [
        ...board.departures.filter(withinWindow).map((c) => entry(c, 'departure')),
        ...board.arrivals.filter(withinWindow).map((c) => entry(c, 'arrival')),
      ],
    };
  }

  async getTrainsBetween(from: string, to: string, date: string): Promise<TrainBetween[]> {
    const [fromCode, toCode] = [from.toUpperCase(), to.toUpperCase()];
    for (const code of [fromCode, toCode]) {
      if (knownStationName(code) === null) throw new NotFoundError('That station was not found.');
    }
    const connections = SAMPLE_CONNECTIONS[`${fromCode}-${toCode}`] ?? [];
    return connections.map((c) => {
      const departureMs = offsetToMs(date, parseClockTime(c.departs) ?? 0);
      return {
        number: c.number,
        name: c.name,
        // Sample connections have no day offsets; treat each as starting at `from`.
        startDate: date,
        departure: toIstIso(departureMs),
        arrival: toIstIso(departureMs + c.durationMinutes * MINUTE_MS),
        durationMinutes: c.durationMinutes,
        averageDelayMinutes: c.averageDelayMinutes,
        classes: c.classes.map((entry) => ({ ...entry })),
      };
    });
  }

  async getPunctuality(trainNumber: string): Promise<PunctualityStats> {
    const train = this.train(trainNumber);
    const today = istDateOf(this.clock.now());
    return {
      averageDelayMinutes: train.punctuality.averageDelayMinutes,
      onTimePercent: train.punctuality.onTimePercent,
      stations: train.stops.map((s, index) => ({
        code: s.code,
        name: s.name,
        averageDelayMinutes: train.punctuality.stationDelays[index] ?? 0,
      })),
      recentRuns: train.punctuality.recentDelays.map((delayMinutes, index) => ({
        date: addDays(today, -(index + 1)),
        delayMinutes,
      })),
    };
  }

  async getDisruptions(): Promise<TrainDisruption[]> {
    return SAMPLE_DISRUPTIONS.map((disruption) => ({ ...disruption }));
  }

  private train(trainNumber: string): SampleTrain {
    const train = TRAINS_BY_NUMBER.get(trainNumber);
    if (!train) throw new NotFoundError('That train was not found.');
    return train;
  }

  /** Origin departure of the generated run, on a whole minute. */
  private departureMs(train: SampleTrain): number {
    const now = this.clock.now();
    if (train.departsAt === undefined) return floorToMinute(now) + train.departsInMinutes * MINUTE_MS;

    // A daily train: the latest run that is still on the way, otherwise the next one to leave.
    const today = istDateOf(now);
    const minuteOfDay = parseClockTime(train.departsAt) ?? 0;
    const durationMs = train.stops[train.stops.length - 1]!.minutes * MINUTE_MS;
    const departure = (daysFromToday: number): number => offsetToMs(addDays(today, daysFromToday), minuteOfDay);
    for (const daysFromToday of [0, -1, -2]) {
      const start = departure(daysFromToday);
      if (start <= now && now < start + durationMs) return start;
    }
    return departure(0) > now ? departure(0) : departure(1);
  }
}
