/**
 * Provider-facing domain types: what a `RailProvider` hands to the services.
 * They are deliberately more permissive than the HTTP contract (more `null`s,
 * no per-request state) so that each answer can be cached for as long as it is
 * true and merged into a contract payload afterwards.
 */
import type { Disruption, LiveState, LonLat, Punctuality, StationRef } from './contract.js';

/** A stop of the date-independent timetable. */
export interface TimetableStop {
  code: string;
  name: string;
  lat: number | null;
  lon: number | null;
  distanceKm: number | null;
  /** Minutes after 00:00 IST of the journey start date. `null` at the origin. */
  arrivalOffsetMinutes: number | null;
  /** Minutes after 00:00 IST of the journey start date. `null` at the terminus. */
  departureOffsetMinutes: number | null;
  platform: string | null;
  /**
   * Stations the train runs through without stopping between this stop and
   * the next, in running order, each strictly between the two by distance.
   * Absent or empty when the provider lists halts only (irctc.dev).
   */
  passing?: PassingPoint[];
}

/** A station on the line where the train does not stop. */
export interface PassingPoint {
  code: string;
  name: string;
  lat: number | null;
  lon: number | null;
  /** Along the route from the origin; always known, or the point is left out. */
  distanceKm: number;
}

/** A train's schedule, valid for any journey date. */
export interface Timetable {
  number: string;
  name: string;
  from: StationRef;
  to: StationRef;
  distanceKm: number | null;
  durationMinutes: number | null;
  /** Halting stops only, in running order, at least two. Stations without a stop hang off them as `passing`. */
  stops: TimetableStop[];
  /** Coach order from the engine; `[]` when the provider does not include it with the schedule. */
  formation: string[];
  /** Days the train leaves its origin (`MON`..`SUN`); absent or empty when unknown. */
  runningDays?: string[] | null;
}

export type LiveStopState = 'departed' | 'at_station' | 'upcoming' | 'skipped';

/** Live information about one stop of a run. */
export interface LiveStopUpdate {
  /**
   * Station code. `null` when the provider names stops only (irctc.dev): the
   * stop is then matched to the timetable by `name` and `distanceKm` (see `resolveLiveStops`).
   */
  code: string | null;
  name?: string | null;
  distanceKm?: number | null;
  state: LiveStopState | null;
  /** Actual or predicted times, ISO 8601 +05:30. */
  expectedArrival: string | null;
  expectedDeparture: string | null;
  delayMinutes: number | null;
  platform: string | null;
}

/** What a provider knows about one run of a train right now. */
export interface LiveSnapshot {
  /** Journey start date (`YYYY-MM-DD`) of the run this snapshot describes. */
  startDate: string;
  status: LiveState;
  lat: number | null;
  lon: number | null;
  speedKmh: number | null;
  delayMinutes: number | null;
  /** Hints only: the service derives the final codes from the stop statuses. */
  lastStationCode: string | null;
  nextStationCode: string | null;
  description: string | null;
  /** ISO 8601 +05:30. */
  updatedAt: string | null;
  stops: LiveStopUpdate[];
  /**
   * The last place the reading reported the train at or past, which may be a
   * station where it does not stop. Places the train among the stations it
   * runs through. Absent or `null` when the provider names no place.
   */
  location?: ReportedLocation | null;
  /** Set by projection: true when progress or position is estimated rather than reported. */
  estimated?: boolean;
}

/** A reported place: by code (RailRadar), by name (irctc.dev), with its distance when given. */
export interface ReportedLocation {
  code: string | null;
  name: string | null;
  distanceKm: number | null;
}

export type BoardEntryState = 'upcoming' | 'at_station' | 'departed' | 'cancelled';

/** One train calling at a station, with both its arrival and its departure. */
export interface BoardEntry {
  trainNumber: string;
  trainName: string;
  origin: StationRef;
  destination: StationRef;
  platform: string | null;
  state: BoardEntryState;
  /** ISO 8601 +05:30; `null` at the train's origin. */
  scheduledArrival: string | null;
  /** ISO 8601 +05:30; `null` at the train's terminus. */
  scheduledDeparture: string | null;
  expectedArrival: string | null;
  expectedDeparture: string | null;
  delayMinutes: number | null;
}

/** A station board before it is narrowed to departures or arrivals. */
export interface StationBoardData {
  station: StationRef;
  entries: BoardEntry[];
}

/** Punctuality figures of one train; disruptions are merged in by the service. */
export type PunctualityStats = Omit<Punctuality, 'disruptions'>;

/** A current cancellation, diversion or similar, tagged with the train it affects. */
export interface TrainDisruption extends Disruption {
  trainNumber: string;
}

export type { LonLat };
