/**
 * Estimating a run between readings, the way RailOne does: take the last real
 * reading and carry it forward to "now". Pure: no I/O, times passed in.
 *
 * - Stops the reading puts behind the train stay behind it, with their reported times.
 * - Every stop after that is expected when the reading predicted, else at its
 *   scheduled time plus the last known delay, held constant.
 * - A stop whose expected departure has passed is departed; one whose expected
 *   arrival has passed but not its departure is where the train stands; the
 *   first one ahead is next. A run "not started" whose departure has passed is
 *   running; a running one whose arrival has passed has arrived.
 * - The position is interpolated by time between the last departed stop (or the
 *   reported position, when the reading had the train on the same leg) and the
 *   next stop, along the track when there is geometry, else in a straight line.
 *
 * The result is flagged `estimated` unless it is a fresh reading with a
 * reported position that projection left unchanged.
 */
import type { LonLat } from './contract.js';
import type { LiveSnapshot, LiveStopState, LiveStopUpdate, Timetable } from './model.js';
import { MINUTE_MS, offsetToMs, parseIsoToMs, toIstIso } from './time.js';

/** A reading younger than this, with a reported position, is shown as it is. */
export const FRESH_READING_MS = 2 * MINUTE_MS;

export interface ProjectionInput {
  timetable: Timetable;
  /** Journey start date of the run. */
  date: string;
  /** The reading, its stop codes already matched to the timetable. */
  live: LiveSnapshot;
  /** When the reading was taken. */
  readingAtMs: number;
  nowMs: number;
  /** Track geometry `[lon, lat]`; may be empty. */
  geometry: readonly LonLat[];
}

const iso = (ms: number | null): string | null => (ms === null ? null : toIstIso(ms));
/** About a metre: enough for a map pin. */
const round5 = (value: number): number => Math.round(value * 100_000) / 100_000;

export function projectLive(input: ProjectionInput): LiveSnapshot {
  const { timetable, date, live, nowMs } = input;
  if (live.status === 'arrived' || live.status === 'cancelled') return { ...live, estimated: false };

  const stops = timetable.stops;
  const updates = new Map<string, LiveStopUpdate>();
  for (const update of live.stops) if (update.code !== null && !updates.has(update.code)) updates.set(update.code, update);

  // The last stop the reading puts the train at or past: from per-stop states,
  // else from the provider's next/last station hints. A skipped stop says
  // nothing about where the train is (a diverted or cancelled call can lie far
  // ahead), so only departed and at-station count.
  let reported = -1;
  stops.forEach((stop, index) => {
    const state = updates.get(stop.code)?.state;
    if (state === 'departed' || state === 'at_station') reported = index;
  });
  const hinted = new Map<number, LiveStopState>();
  if (reported < 0 && live.status === 'running') {
    const next = stops.findIndex((stop) => stop.code === live.nextStationCode);
    const lastPassed = next > 0 ? next - 1 : stops.findIndex((stop) => stop.code === live.lastStationCode);
    for (let index = 0; index <= lastPassed; index += 1) hinted.set(index, 'departed');
    reported = lastPassed;
  }
  const stateOf = (index: number): LiveStopState | null => updates.get(stops[index]!.code)?.state ?? hinted.get(index) ?? null;
  const reportedUpdate = reported >= 0 ? updates.get(stops[reported]!.code) : undefined;
  const delay = live.delayMinutes ?? reportedUpdate?.delayMinutes ?? 0;
  // When the reading says where the train was, a stop it had not reached then is
  // not passed before the reading's time, whatever its expected time says.
  const progressKnown = reported >= 0 || live.status === 'not_started';
  const passedSinceReading = (ms: number | null): boolean =>
    ms !== null && ms <= nowMs && (!progressKnown || ms > input.readingAtMs);

  const times = stops.map((stop, index) => {
    const update = updates.get(stop.code);
    const scheduledArrival = stop.arrivalOffsetMinutes === null ? null : offsetToMs(date, stop.arrivalOffsetMinutes);
    const scheduledDeparture = stop.departureOffsetMinutes === null ? null : offsetToMs(date, stop.departureOffsetMinutes);
    if (index <= reported) {
      // Behind the train (or where it stands): what the reading says, else scheduled.
      const own = update?.delayMinutes ?? 0;
      return {
        arrival: parseIsoToMs(update?.expectedArrival) ?? (scheduledArrival === null ? null : scheduledArrival + own * MINUTE_MS),
        departure: parseIsoToMs(update?.expectedDeparture) ?? (scheduledDeparture === null ? null : scheduledDeparture + own * MINUTE_MS),
        delay: own,
      };
    }
    // Ahead: the provider's own prediction for the stop if it gave one, else scheduled plus the delay.
    return {
      arrival: parseIsoToMs(update?.expectedArrival) ?? (scheduledArrival === null ? null : scheduledArrival + delay * MINUTE_MS),
      departure: parseIsoToMs(update?.expectedDeparture) ?? (scheduledDeparture === null ? null : scheduledDeparture + delay * MINUTE_MS),
      delay: update?.delayMinutes ?? delay,
    };
  });

  // Carry the stops forward to now.
  const last = stops.length - 1;
  let ahead = false;
  const states = stops.map((stop, index): LiveStopState => {
    const reportedState = stateOf(index);
    if (index < reported) return reportedState === 'skipped' ? 'skipped' : 'departed';
    // A stop ahead that the train will not call at stays skipped and is never "next".
    if (index > reported && reportedState === 'skipped') return 'skipped';
    if (ahead) return 'upcoming';
    const { arrival, departure } = times[index]!;
    const departedAt = index === last ? arrival : departure;
    if (index === reported && reportedState === 'departed') return 'departed';
    if (passedSinceReading(departedAt) || (index === reported && departedAt !== null && departedAt <= nowMs)) return 'departed';
    if (passedSinceReading(arrival) || (index === reported && arrival !== null && arrival <= nowMs)) return 'at_station';
    if (index === reported && reportedState === 'at_station') return 'at_station';
    ahead = true;
    return 'upcoming';
  });

  let status: LiveSnapshot['status'] = live.status;
  const moved = states.some((state) => state === 'departed' || state === 'at_station');
  // Not started, and not due to have left yet: the reading stands as it is.
  if (status === 'not_started' && !moved) return { ...live, estimated: false };
  if (status === 'not_started') status = 'running';
  // The run ends at the last stop it calls at, which is not the timetable's last when that one is skipped.
  const end = states.findLastIndex((state) => state !== 'skipped');
  if (status === 'running' && end >= 0 && states[end] === 'departed') status = 'arrived';

  const projectedStops = stops.map(
    (stop, index): LiveStopUpdate => ({
      code: stop.code,
      state: states[index]!,
      expectedArrival: iso(times[index]!.arrival),
      expectedDeparture: iso(times[index]!.departure),
      delayMinutes: times[index]!.delay,
      platform: updates.get(stop.code)?.platform ?? null,
    }),
  );

  const changed =
    status !== live.status ||
    stops.some((_, index) => {
      const own = stateOf(index);
      return own !== null && own !== states[index];
    });

  // Position and speed.
  const fresh = nowMs - input.readingAtMs <= FRESH_READING_MS;
  const reportedPosition = live.lat !== null && live.lon !== null;
  let lat: number | null = null;
  let lon: number | null = null;
  let speedKmh: number | null = null;
  let interpolated = false;
  if (fresh && reportedPosition && !changed) {
    lat = live.lat;
    lon = live.lon;
    speedKmh = live.speedKmh;
  } else if (status === 'running') {
    const next = states.findIndex((state) => state === 'upcoming' || state === 'at_station');
    const target = stops[next];
    if (target && states[next] === 'at_station') {
      [lat, lon] = [target.lat, target.lon];
      speedKmh = 0;
      interpolated = true;
    } else if (target && next > 0) {
      // The leg starts at the last stop the train called at, passing over skipped ones.
      let previous = next - 1;
      while (previous > 0 && states[previous] === 'skipped') previous -= 1;
      const from = stops[previous]!;
      const dueAt = times[next]!.arrival;
      // Start from the reported position when the reading already had the train on this leg,
      // else from the stop behind it.
      const sameLeg = reportedPosition && previous === reported && !changed && input.readingAtMs < (dueAt ?? 0);
      const origin: LonLat | null = sameLeg
        ? [live.lon!, live.lat!]
        : from.lat !== null && from.lon !== null
          ? [from.lon, from.lat]
          : null;
      const leftAt = sameLeg ? input.readingAtMs : times[previous]!.departure;
      if (origin && target.lat !== null && target.lon !== null && leftAt !== null && dueAt !== null) {
        const fraction = dueAt > leftAt ? Math.min(1, Math.max(0, (nowMs - leftAt) / (dueAt - leftAt))) : 1;
        [lon, lat] = pointBetween(input.geometry, origin, [target.lon, target.lat], fraction).map(round5) as LonLat;
        interpolated = true;
        const legStart = times[previous]!.departure;
        // Overdue at the next stop: held just short of it, at no particular speed.
        if (nowMs < dueAt && from.distanceKm !== null && target.distanceKm !== null && legStart !== null && dueAt > legStart) {
          speedKmh = Math.round(((target.distanceKm - from.distanceKm) / (dueAt - legStart)) * 3_600_000);
        }
      }
    }
  }

  return {
    ...live,
    status,
    lat,
    lon,
    speedKmh,
    delayMinutes: status === 'running' || status === 'arrived' ? delay : live.delayMinutes,
    // Hints and the reported description describe the moment of the reading.
    lastStationCode: changed ? null : live.lastStationCode,
    nextStationCode: changed ? null : live.nextStationCode,
    description: changed ? null : live.description,
    stops: projectedStops,
    estimated: changed || interpolated,
  };
}

/** Squared planar distance, with longitude shortened by the latitude. */
function distance2(a: LonLat, b: LonLat): number {
  const k = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  const dx = (a[0] - b[0]) * k;
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

const nearest = (route: readonly LonLat[], point: LonLat): number => {
  let best = 0;
  route.forEach((candidate, index) => {
    if (distance2(candidate, point) < distance2(route[best]!, point)) best = index;
  });
  return best;
};

/**
 * The point `fraction` of the way from `a` to `b`: along the track between the
 * points nearest to them when the track is known, else in a straight line.
 */
export function pointBetween(route: readonly LonLat[], a: LonLat, b: LonLat, fraction: number): LonLat {
  const straight: LonLat = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
  if (route.length < 2) return straight;
  const from = nearest(route, a);
  const to = nearest(route, b);
  if (to <= from) return straight;
  const lengths: number[] = [];
  let total = 0;
  for (let i = from; i < to; i += 1) {
    const length = Math.sqrt(distance2(route[i]!, route[i + 1]!));
    lengths.push(length);
    total += length;
  }
  if (total === 0) return straight;
  let remaining = total * fraction;
  for (let i = from; i < to; i += 1) {
    const length = lengths[i - from]!;
    if (remaining <= length) {
      const t = length === 0 ? 0 : remaining / length;
      const p = route[i]!;
      const q = route[i + 1]!;
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    }
    remaining -= length;
  }
  return route[to]!;
}
