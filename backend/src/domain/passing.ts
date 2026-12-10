/**
 * Stations a train runs through without stopping, placed in time and against
 * the train's progress. Pure: no I/O, times passed in.
 *
 * - Scheduled times are interpolated by distance between the scheduled
 *   departure from the stop behind and the scheduled arrival at the stop ahead.
 *   Expected times are those plus the delay at the stop ahead (the train's
 *   current delay while it runs that leg).
 * - On the leg the train is running, its position is estimated by the same
 *   expected times, starting from the last reported place when the reading put
 *   the train on that leg. Stations up to the position are passed, the first
 *   one after it is next. Legs behind the train are passed, legs ahead upcoming.
 */
import type { PassingStation, PassingStatus } from './contract.js';
import { sameStationName } from './liveStops.js';
import type { ReportedLocation, TimetableStop } from './model.js';
import type { StopTimes } from './stops.js';
import { MINUTE_MS, toIstIso } from './time.js';

/** One end of a leg: where it is along the route and when the train is there. */
export interface LegEnd {
  km: number | null;
  ms: number | null;
}

/** The moment `km` is reached on a leg run at even speed, to the minute; `null` without times or distances. */
export function interpolatePassMs(from: LegEnd, to: LegEnd, km: number): number | null {
  if (from.km === null || to.km === null || from.ms === null || to.ms === null) return null;
  if (to.km <= from.km || to.ms < from.ms) return null;
  const fraction = Math.min(1, Math.max(0, (km - from.km) / (to.km - from.km)));
  return Math.round((from.ms + fraction * (to.ms - from.ms)) / MINUTE_MS) * MINUTE_MS;
}

/** Where a leg lies relative to the train. */
export type LegProgress = 'behind' | 'current' | 'ahead';

/**
 * Statuses along one leg, in running order: on the current leg every station
 * up to `positionKm` is passed and the first one after it is next.
 */
export function passingStatuses(
  points: readonly { distanceKm: number }[],
  progress: LegProgress,
  positionKm: number | null,
): PassingStatus[] {
  if (progress === 'behind') return points.map(() => 'passed');
  if (progress === 'ahead') return points.map(() => 'upcoming');
  let nextSeen = false;
  return points.map((point): PassingStatus => {
    if (!nextSeen && positionKm !== null && point.distanceKm <= positionKm) return 'passed';
    if (nextSeen) return 'upcoming';
    nextSeen = true;
    return 'next';
  });
}

export interface LegPositionInput {
  /** The stop behind and its (expected) departure. */
  from: LegEnd;
  /** The stop ahead and its (expected) arrival. */
  to: LegEnd;
  nowMs: number;
  /** True when the train is known to stand at the stop ahead. */
  atStopAhead: boolean;
  /** The last reported place and when it was reported, when it lies on this leg. */
  reported: { km: number; atMs: number } | null;
}

/** How far along the route the train is on its current leg, in km; `null` without distances. */
export function positionOnLeg(input: LegPositionInput): number | null {
  const { from, to, reported } = input;
  if (from.km === null || to.km === null) return null;
  if (input.atStopAhead) return to.km;
  let start: LegEnd = from;
  if (reported && reported.km >= from.km && reported.km <= to.km && (from.ms === null || reported.atMs >= from.ms)) {
    start = { km: reported.km, ms: reported.atMs };
  }
  const startKm = start.km as number;
  if (start.ms === null || to.ms === null || to.ms <= start.ms) return startKm;
  const fraction = Math.min(1, Math.max(0, (input.nowMs - start.ms) / (to.ms - start.ms)));
  return startKm + fraction * (to.km - startKm);
}

/** Distance of a reported place on the leg from `behind` to `ahead`, by distance, code or name. */
export function reportedKm(location: ReportedLocation | null | undefined, behind: TimetableStop, ahead: TimetableStop): number | null {
  if (!location) return null;
  if (location.distanceKm !== null) return location.distanceKm;
  // Only this leg is searched, so a common name cannot match a station far away.
  const places = [behind, ...(behind.passing ?? []), ahead];
  const byCode = location.code ? places.find((place) => place.code === location.code) : undefined;
  const byName = !byCode && location.name ? places.find((place) => sameStationName(place.name, location.name!)) : undefined;
  return (byCode ?? byName)?.distanceKm ?? null;
}

export interface PassingInput {
  stops: readonly TimetableStop[];
  /** Scheduled times of each stop, aligned with `stops`. */
  scheduled: readonly StopTimes[];
  /**
   * Delay in minutes at each stop, aligned with `stops`. The stations before a
   * stop are expected that late too: it is the train's current delay on the
   * leg it runs, or the stop's own when the provider predicts one.
   */
  delays: readonly number[];
  /** The stop the train is heading for or standing at; `null` once arrived. */
  nextIndex: number | null;
  /** True when live data has the train standing at the stop at `nextIndex`. */
  atNextStop: boolean;
  location: ReportedLocation | null;
  /** When the reading behind `location` was taken. */
  readingAtMs: number | null;
  nowMs: number;
}

const iso = (ms: number | null): string | null => (ms === null ? null : toIstIso(ms));

/** The stations without a stop after each stop, aligned with `stops`. */
export function passingByStop(input: PassingInput): PassingStation[][] {
  const { stops, nextIndex } = input;
  return stops.map((stop, index): PassingStation[] => {
    const points = stop.passing ?? [];
    const ahead = stops[index + 1];
    if (points.length === 0 || !ahead) return [];

    const progress: LegProgress =
      nextIndex === null || index + 1 < nextIndex ? 'behind' : index + 1 === nextIndex ? 'current' : 'ahead';
    const scheduledFrom = { km: stop.distanceKm, ms: input.scheduled[index]?.departureMs ?? null };
    const scheduledTo = { km: ahead.distanceKm, ms: input.scheduled[index + 1]?.arrivalMs ?? null };
    // The leg as the train runs it now: the schedule shifted by the delay at the stop ahead.
    const delayMs = (input.delays[index + 1] ?? 0) * MINUTE_MS;
    const shift = (ms: number | null): number | null => (ms === null ? null : ms + delayMs);
    const expectedFrom = { km: scheduledFrom.km, ms: shift(scheduledFrom.ms) };
    const expectedTo = { km: scheduledTo.km, ms: shift(scheduledTo.ms) };

    let positionKm: number | null = null;
    if (progress === 'current') {
      const km = reportedKm(input.location, stop, ahead);
      positionKm = positionOnLeg({
        from: expectedFrom,
        to: expectedTo,
        nowMs: input.nowMs,
        atStopAhead: input.atNextStop,
        reported: km !== null && input.readingAtMs !== null ? { km, atMs: input.readingAtMs } : null,
      });
    }
    const statuses = passingStatuses(points, progress, positionKm);

    return points.map((point, at) => ({
      code: point.code,
      name: point.name,
      lat: point.lat,
      lon: point.lon,
      distanceKm: point.distanceKm,
      scheduledPass: iso(interpolatePassMs(scheduledFrom, scheduledTo, point.distanceKm)),
      expectedPass: iso(interpolatePassMs(expectedFrom, expectedTo, point.distanceKm)),
      status: statuses[at] ?? 'upcoming',
    }));
  });
}
