/**
 * One user's journey on a train run: where it stands, what the Lock Screen
 * shows, and the alert texts. Pure: the train and the time are passed in.
 */
import type { Train, TrainStop } from '../domain/contract.js';
import type { Timetable } from '../domain/model.js';
import { HOUR_MS, MINUTE_MS, istMinuteOfDay, offsetToMs, parseIsoToMs } from '../domain/time.js';
import type { ContentState, PushTrip } from './model.js';

/** Trips are watched from this long before the scheduled departure at `fromCode`. */
export const WATCH_LEAD_MS = 6 * HOUR_MS;
/** ...until this long after the arrival at `toCode`, plus the train's known delay. */
export const WATCH_TAIL_MS = HOUR_MS;
/** Longest delay that keeps extending the watch (as `domain/refresh.ts` follows late runs). */
export const WATCH_MAX_DELAY_MS = 12 * HOUR_MS;

/** Indexes of the user's stations in a list of stops; `null` when they are missing or out of order. */
export function journeyIndexes(stops: ReadonlyArray<{ code: string }>, trip: PushTrip): { from: number; to: number } | null {
  const from = stops.findIndex((stop) => stop.code === trip.fromCode);
  const to = stops.findIndex((stop, index) => index > from && stop.code === trip.toCode);
  return from >= 0 && to > from ? { from, to } : null;
}

/** Scheduled departure at `fromCode` and arrival at `toCode`, epoch ms; `null` when the stations are not on the route. */
export function scheduledJourney(timetable: Timetable, trip: PushTrip): { departure: number; arrival: number } | null {
  const indexes = journeyIndexes(timetable.stops, trip);
  if (!indexes) return null;
  const from = timetable.stops[indexes.from]!;
  const to = timetable.stops[indexes.to]!;
  const departure = from.departureOffsetMinutes ?? from.arrivalOffsetMinutes;
  const arrival = to.arrivalOffsetMinutes ?? to.departureOffsetMinutes;
  if (departure === null || arrival === null) return null;
  return { departure: offsetToMs(trip.date, departure), arrival: offsetToMs(trip.date, arrival) };
}

/**
 * Whether the trip is worth watching now: from 6 h before the scheduled
 * departure at `fromCode` until an hour after the arrival at `toCode`, plus
 * the delay when known. An unknown delay (`undefined`, nothing read yet)
 * keeps the trip open for as long as a late run is followed.
 */
export function inWatchWindow(timetable: Timetable, trip: PushTrip, nowMs: number, knownDelayMinutes: number | undefined): boolean {
  const journey = scheduledJourney(timetable, trip);
  if (!journey) return false;
  const delayMs =
    knownDelayMinutes === undefined ? WATCH_MAX_DELAY_MS : Math.min(WATCH_MAX_DELAY_MS, Math.max(0, knownDelayMinutes) * MINUTE_MS);
  return nowMs >= journey.departure - WATCH_LEAD_MS && nowMs <= journey.arrival + WATCH_TAIL_MS + delayMs;
}

export type JourneyStatus = ContentState['status'];

export interface JourneyView {
  status: JourneyStatus;
  from: TrainStop;
  to: TrainStop;
  /** The stop the train is heading for within the journey (`from` before departure); `null` once over. */
  next: TrainStop | null;
  /** Delay at the next relevant stop: departure delay at `from` before it, then the next stop's. */
  delayMinutes: number;
  /** Expected departure from `from`, epoch ms. */
  departureMs: number;
  /** Expected arrival at `to`, epoch ms. */
  arrivalMs: number;
  /** Platform at `from` before departure from it, at `to` after. */
  platform: string | null;
  /** 0...1 along the journey by distance. */
  progress: number;
  /** True when the train has a live reading (platforms and delays are then worth announcing). */
  hasLive: boolean;
}

const msOf = (value: string | null): number | null => parseIsoToMs(value);

const departureOf = (stop: TrainStop): number =>
  msOf(stop.expectedDeparture) ?? msOf(stop.scheduledDeparture) ?? msOf(stop.expectedArrival) ?? msOf(stop.scheduledArrival) ?? 0;

const arrivalOf = (stop: TrainStop): number =>
  msOf(stop.expectedArrival) ?? msOf(stop.scheduledArrival) ?? msOf(stop.expectedDeparture) ?? msOf(stop.scheduledDeparture) ?? 0;

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Where the user's journey stands; `null` when their stations are not on the route. */
export function viewJourney(train: Train, trip: PushTrip, nowMs: number): JourneyView | null {
  const indexes = journeyIndexes(train.stops, trip);
  if (!indexes) return null;
  const stops = train.stops;
  const from = stops[indexes.from]!;
  const to = stops[indexes.to]!;
  const nextIndex = stops.findIndex((stop) => stop.status === 'next');
  // -1: every stop is behind the train.
  const headingFor = nextIndex === -1 ? stops.length : nextIndex;
  const arrivalMs = arrivalOf(to);
  const departureMs = departureOf(from);

  let status: JourneyStatus;
  if (train.live?.status === 'cancelled') status = 'cancelled';
  else if (headingFor > indexes.to || (headingFor === indexes.to && arrivalMs <= nowMs) || train.live?.status === 'arrived') {
    status = 'arrived';
  } else if (headingFor > indexes.from) status = 'running';
  else status = 'upcoming';

  const next = status === 'upcoming' ? from : status === 'running' ? (stops[headingFor] ?? to) : null;
  const delayStop = status === 'upcoming' ? from : (next ?? to);

  let progress = 0;
  if (status === 'arrived') progress = 1;
  else if (status === 'running') {
    const previous = stops[headingFor - 1] ?? from;
    const target = stops[headingFor] ?? to;
    const leftAt = departureOf(previous);
    const dueAt = arrivalOf(target);
    const leg = dueAt > leftAt ? clamp01((nowMs - leftAt) / (dueAt - leftAt)) : 0;
    const km = (stop: TrainStop) => stop.distanceKm;
    const [fromKm, toKm, prevKm, nextKm] = [km(from), km(to), km(previous), km(target)];
    if (fromKm !== null && toKm !== null && prevKm !== null && nextKm !== null && toKm > fromKm) {
      progress = clamp01((prevKm + leg * (nextKm - prevKm) - fromKm) / (toKm - fromKm));
    } else {
      // Without distances, by stops.
      progress = clamp01((headingFor - 1 + leg - indexes.from) / (indexes.to - indexes.from));
    }
  }

  return {
    status,
    from,
    to,
    next,
    delayMinutes: Math.round(delayStop.delayMinutes),
    departureMs,
    arrivalMs,
    platform: status === 'upcoming' ? from.platform : to.platform,
    progress,
    hasLive: train.live !== null,
  };
}

const seconds = (ms: number): number => Math.floor(ms / 1000);

/** The Live Activity content for a journey. `readingAtMs` is when the reading behind it was taken. */
export function contentStateOf(view: JourneyView, readingAtMs: number): ContentState {
  const next = view.next;
  const nextArrival = next === null ? null : next === view.from && view.status === 'upcoming' ? view.departureMs : arrivalOf(next);
  return {
    status: view.status,
    delayMinutes: view.delayMinutes,
    nextStopName: next?.name ?? null,
    nextStopArrival: nextArrival === null ? null : seconds(nextArrival),
    destinationArrival: seconds(view.arrivalMs),
    platform: view.platform,
    progress: Math.round(view.progress * 1000) / 1000,
    updatedAt: seconds(readingAtMs),
    originDeparture: seconds(view.departureMs),
    originDelayMinutes: view.status === 'cancelled' ? null : Math.round(view.from.delayMinutes),
    destinationDelayMinutes: view.status === 'cancelled' ? null : Math.round(view.to.delayMinutes),
  };
}

// ---- Alert texts: short, plain, factual. No em dashes.

const pad = (value: number): string => String(value).padStart(2, '0');

/** `08:57` in IST. */
export function clockTime(ms: number): string {
  const minutes = istMinuteOfDay(ms);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-09` → `9 Dec`. */
export function shortDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]}`;
}

export const alertTitle = (train: Pick<Train, 'number' | 'name'>): string => `${train.number} ${train.name}`;

export function platformText(platform: string, station: string, changed: boolean): string {
  return changed ? `Platform changed to ${platform} at ${station}` : `Platform ${platform} at ${station}`;
}

export function delayText(view: JourneyView): string {
  const late = Math.max(0, view.delayMinutes);
  const running = late === 0 ? 'Now running on time.' : `Running ${late} min late.`;
  const when =
    view.status === 'upcoming'
      ? `Departs ${view.from.name} at ${clockTime(view.departureMs)}.`
      : `Arrives ${view.to.name} at ${clockTime(view.arrivalMs)}.`;
  return `${running} ${when}`;
}

export const cancelledText = (date: string): string => `Cancelled for the journey on ${shortDate(date)}.`;

/** The alert that comes with a Live Activity the server starts. */
export function startText(view: JourneyView): string {
  return view.status === 'upcoming'
    ? `Leaves ${view.from.name} at ${clockTime(view.departureMs)}. Follow it live on your Lock Screen.`
    : `On its way to ${view.to.name}. Follow it live on your Lock Screen.`;
}

export function arrivalText(view: JourneyView, nowMs: number): string {
  const minutes = Math.max(1, Math.round((view.arrivalMs - nowMs) / MINUTE_MS));
  const platform = view.to.platform ? ` Platform ${view.to.platform}.` : '';
  return `Arriving at ${view.to.name} in about ${minutes} min.${platform}`;
}

export function chartText(passengers: ReadonlyArray<{ coach: string | null; berth: number | null; currentStatus: string }>): string {
  const seats = passengers.map((passenger) =>
    passenger.coach ? `${passenger.coach}${passenger.berth === null ? '' : ` ${passenger.berth}`}` : passenger.currentStatus,
  );
  const [only] = seats;
  if (seats.length === 1 && only !== undefined) {
    const passenger = passengers[0]!;
    if (passenger.coach && passenger.berth !== null) return `Chart prepared. Coach ${passenger.coach}, berth ${passenger.berth}.`;
    return `Chart prepared. ${only}.`;
  }
  return seats.length > 0 ? `Chart prepared. ${seats.join(', ')}.` : 'Chart prepared.';
}

/** `25 min`, `1 h`, `2 h 10 min` until `ms`; at least a minute. */
function timeUntil(ms: number, nowMs: number): string {
  const minutes = Math.max(1, Math.round((ms - nowMs) / MINUTE_MS));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
}

/** `6 min late` or `on time`. */
const lateness = (delayMinutes: number): string => (delayMinutes > 0 ? `${Math.round(delayMinutes)} min late` : 'on time');

/** About 30 minutes before the arrival at `toCode` (the `arrival` preference). */
export function approachingText(view: JourneyView, nowMs: number): string {
  return `About ${timeUntil(view.arrivalMs, nowMs)} to ${view.to.name}. Due at ${clockTime(view.arrivalMs)}.`;
}

/** The train left the user's boarding station (the `journey` preference). */
export function departedText(view: JourneyView): string {
  return `Left ${view.from.name} at ${clockTime(view.departureMs)}, ${lateness(view.from.delayMinutes)}. Arrives ${view.to.name} at ${clockTime(view.arrivalMs)}.`;
}

/** The user's station is the next stop (the `journey` preference). */
export function nextStopText(view: JourneyView, nowMs: number): string {
  const platform = view.to.platform ? ` Platform ${view.to.platform}.` : '';
  return `Next stop: ${view.to.name}, about ${timeUntil(view.arrivalMs, nowMs)}.${platform}`;
}

// ---- Friends' trains. The title names the friend; the body names the train.

/** `Aarav's train`. */
const friendsTrain = (name: string): string => `${name}'s train`;

export interface FriendAlertText {
  title: string;
  body: string;
}

export function friendArrivedText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  return {
    title: `${friendsTrain(friend)} has arrived`,
    body: `${alertTitle(train)} reached ${view.to.name} at ${clockTime(view.arrivalMs)}, ${lateness(view.to.delayMinutes)}.`,
  };
}

export function friendDepartedText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  return {
    title: `${friendsTrain(friend)} has left`,
    body: `${alertTitle(train)} left ${view.from.name} at ${clockTime(view.departureMs)}, ${lateness(view.from.delayMinutes)}. Due in ${view.to.name} at ${clockTime(view.arrivalMs)}.`,
  };
}

export function friendApproachingText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView, nowMs: number): FriendAlertText {
  return {
    title: `${friendsTrain(friend)} is nearly there`,
    body: `${alertTitle(train)} is due in ${view.to.name} at ${clockTime(view.arrivalMs)}, in about ${timeUntil(view.arrivalMs, nowMs)}.`,
  };
}

export function friendDelayText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  const late = Math.max(0, view.delayMinutes);
  const when =
    view.status === 'upcoming'
      ? `Leaves ${view.from.name} at ${clockTime(view.departureMs)}.`
      : `Due in ${view.to.name} at ${clockTime(view.arrivalMs)}.`;
  return late === 0
    ? { title: `${friendsTrain(friend)} is on time`, body: `${alertTitle(train)} is back on time. ${when}` }
    : { title: `${friendsTrain(friend)} is running late`, body: `${alertTitle(train)} is running ${late} min late. ${when}` };
}

export function friendCancelledText(friend: string, train: Pick<Train, 'number' | 'name'>, date: string): FriendAlertText {
  return { title: `${friendsTrain(friend)} is cancelled`, body: `${alertTitle(train)} on ${shortDate(date)} is cancelled.` };
}

export function friendPlatformText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView, changed: boolean): FriendAlertText {
  const platform = view.to.platform ?? '';
  return {
    title: `Platform for ${friendsTrain(friend)}`,
    body: `${changed ? 'Platform changed to' : 'Platform'} ${platform} at ${view.to.name} for ${alertTitle(train)}.`,
  };
}
