/**
 * When to ask a provider again. Pure: the current time is passed in.
 *
 * Live status is the bulk of upstream use, so it is read rarely and projected
 * to "now" in between (see `projection.ts`):
 * - no reading before `leadMs` ahead of the scheduled departure (the timetable
 *   is served as "not started");
 * - none after a reading says the run arrived or was cancelled, nor later than
 *   `AFTER_END_MS` past the scheduled arrival;
 * - while running, one reading per `baseMs`, stretched to `maxMs` while the
 *   next stop is more than `longStretchMs` away;
 * - never more often than `baseMs`, however many people look: every reading
 *   is cached per train and run and shared by all of them.
 */
import type { PnrStatus } from './contract.js';
import type { LiveSnapshot, Timetable } from './model.js';
import { projectLive } from './projection.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, addDays, istDateOf, istMidnightMs, offsetToMs, parseIsoToMs } from './time.js';

export interface LiveRefreshPolicy {
  /** Shortest time between two readings of one run. */
  baseMs: number;
  /** Longest time between two readings of a running train. */
  maxMs: number;
  /** A next stop further away than this allows `maxMs`. */
  longStretchMs: number;
  /** How long before the scheduled departure the first reading is taken. */
  leadMs: number;
}

export const DEFAULT_LIVE_REFRESH: LiveRefreshPolicy = {
  baseMs: 5 * MINUTE_MS,
  maxMs: 15 * MINUTE_MS,
  longStretchMs: 45 * MINUTE_MS,
  leadMs: 30 * MINUTE_MS,
};

/** A run is still followed this long after its scheduled arrival (late trains). */
export const AFTER_END_MS = 12 * HOUR_MS;
/** Without a reading, a run is taken as over this long after its scheduled arrival. */
export const UNREAD_RUN_GRACE_MS = HOUR_MS;
/** With a reading of a late train, this much on top of its delay. */
const LATE_RUN_GRACE_MS = 2 * HOUR_MS;
/** How long a reading of a finished run is kept: no more calls for that run. */
export const FINISHED_RUN_TTL_MS = 3 * DAY_MS;

/** Scheduled start and end of the run starting on `date`, epoch ms. */
export function runWindow(timetable: Timetable, date: string): { start: number; end: number } {
  const first = timetable.stops[0];
  const last = timetable.stops[timetable.stops.length - 1];
  const startOffset = first?.departureOffsetMinutes ?? first?.arrivalOffsetMinutes ?? 0;
  const endOffset = last?.arrivalOffsetMinutes ?? last?.departureOffsetMinutes ?? startOffset;
  return { start: offsetToMs(date, startOffset), end: offsetToMs(date, endOffset) };
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** Whether the train leaves its origin on `date` (always true when running days are unknown). */
export function runsOn(timetable: Timetable, date: string): boolean {
  const days = timetable.runningDays;
  if (!days || days.length === 0) return true;
  const weekday = WEEKDAYS[new Date(istMidnightMs(date) + 330 * MINUTE_MS).getUTCDay()]!;
  return days.includes(weekday);
}

/**
 * The start date (at the origin) of the run that leaves `stationCode` on
 * `date`, worked out from the station's day in the timetable: a booking's date
 * is the day of boarding, which is a day or more after the start for a station
 * reached on day 2 or later. `null` when the station is not on the route.
 *
 * The departure's day is tried first, then the arrival's (a stop either side
 * of midnight), and the first that the train runs on wins; when neither does,
 * the departure's day is answered (and asking for it says `not_running`).
 */
export function startDateAt(timetable: Timetable, stationCode: string, date: string): string | null {
  const code = stationCode.toUpperCase();
  const stop = timetable.stops.find((candidate) => candidate.code.toUpperCase() === code);
  if (!stop) return null;
  const dayOf = (offset: number | null): number | null => (offset === null ? null : Math.floor(offset / (24 * 60)));
  const days = [dayOf(stop.departureOffsetMinutes), dayOf(stop.arrivalOffsetMinutes)].filter((day): day is number => day !== null);
  const candidates = [...new Set(days.length > 0 ? days : [0])].map((day) => addDays(date, -day));
  return candidates.find((candidate) => runsOn(timetable, candidate)) ?? candidates[0]!;
}

/**
 * Whether the run starting on `date` is over, judged by its last reading if
 * there is one: arrived or cancelled is over; a late train is followed for
 * its delay plus two hours past the scheduled arrival (at most
 * `AFTER_END_MS`); without a reading, one hour past it.
 */
export function runIsOver(timetable: Timetable, date: string, reading: LiveSnapshot | null, nowMs: number): boolean {
  if (reading?.status === 'arrived' || reading?.status === 'cancelled') return true;
  const { end } = runWindow(timetable, date);
  const grace = reading
    ? Math.min(AFTER_END_MS, Math.max(0, reading.delayMinutes ?? 0) * MINUTE_MS + LATE_RUN_GRACE_MS)
    : UNREAD_RUN_GRACE_MS;
  return nowMs > end + grace;
}

/**
 * The run a request without a date means: the latest one that has started (or
 * is about to, within `leadMs`) and is not over; otherwise the next one to
 * leave. Chosen here rather than by the provider so that dated and undated
 * requests share one cached reading. `readingOf` gives the last cached
 * reading of a run, if any (no request is made for it).
 */
export function currentRunDate(
  timetable: Timetable,
  nowMs: number,
  leadMs: number,
  readingOf: (date: string) => LiveSnapshot | null = () => null,
): string {
  const today = istDateOf(nowMs);
  const { start, end } = runWindow(timetable, today);
  const spanDays = Math.ceil((end - start) / DAY_MS) + 1;
  for (let back = 0; back <= spanDays; back += 1) {
    const date = addDays(today, -back);
    if (!runsOn(timetable, date)) continue;
    const window = runWindow(timetable, date);
    if (window.start - leadMs > nowMs) continue;
    if (!runIsOver(timetable, date, readingOf(date), nowMs)) return date;
    break;
  }
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const date = addDays(today, ahead);
    if (runsOn(timetable, date) && runWindow(timetable, date).start - leadMs > nowMs) return date;
  }
  return today;
}

/** Whether a live reading of the run starting on `date` can be worth a request now. */
export function liveReadingDue(timetable: Timetable, date: string, nowMs: number, policy: LiveRefreshPolicy): boolean {
  const { start, end } = runWindow(timetable, date);
  return nowMs >= start - policy.leadMs && nowMs <= end + AFTER_END_MS;
}

/** How long a fresh reading stays good enough: the time until the next one is taken. */
export function liveReadingTtl(
  timetable: Timetable,
  date: string,
  reading: LiveSnapshot | null,
  nowMs: number,
  policy: LiveRefreshPolicy,
): number {
  const base = policy.baseMs;
  const max = Math.max(base, policy.maxMs);
  if (!reading) return base;
  if (reading.status === 'arrived' || reading.status === 'cancelled') return FINISHED_RUN_TTL_MS;
  if (reading.status !== 'running') return base;

  const projected = projectLive({ timetable, date, live: reading, nowMs, readingAtMs: nowMs, geometry: [] });
  const nextCode = projected.stops.find((stop) => stop.state === 'upcoming' || stop.state === 'at_station');
  const nextArrival = parseIsoToMs(nextCode?.expectedArrival);
  if (nextCode?.state === 'upcoming' && nextArrival !== null && nextArrival - nowMs > policy.longStretchMs) return max;
  return base;
}

// ---- PNR

export const PNR_OPEN_TTL_MS = 30 * MINUTE_MS;
/** A PNR whose journey is over is not asked for again. */
export const PNR_FINISHED_TTL_MS = 30 * DAY_MS;

/** End of a journey booked for `date`: the longest Indian runs take under three days. */
export function pnrJourneyEnd(pnr: Pick<PnrStatus, 'date'>): number {
  return istMidnightMs(addDays(pnr.date, 3));
}

/**
 * Lifetime of a PNR status: 30 min while the chart is open, until the journey
 * ends once it is prepared (berths no longer move), and practically forever
 * once the journey is over.
 */
export function pnrTtl(pnr: Pick<PnrStatus, 'date' | 'chartPrepared'>, nowMs: number): number {
  const end = pnrJourneyEnd(pnr);
  if (nowMs >= end) return PNR_FINISHED_TTL_MS;
  if (pnr.chartPrepared) return Math.max(PNR_OPEN_TTL_MS, end - nowMs);
  return PNR_OPEN_TTL_MS;
}

/** Changes whenever any passenger's status, coach or berth changes: a new prediction is only worth asking then. */
export function pnrStatusSignature(pnr: Pick<PnrStatus, 'passengers'>): string {
  return pnr.passengers.map((p) => `${p.index}=${p.currentStatus}/${p.coach ?? ''}/${p.berth ?? ''}`).join(',');
}
