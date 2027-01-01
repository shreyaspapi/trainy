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
//
// Each text is a template and its values: the template is the English with
// `%@` for each value, and the key of the apps' translation catalog
// (`localization/sources/core-push.json`). iOS gets it as `loc-key` and
// `loc-args`, Android as `bodyKey` and `bodyArgs`. Values are only names,
// codes, numbers, times and dates; where the English differs by case ("on
// time" or "25 min late"), each case is a template of its own.

/** An alert text in English, and the template and values it is made of. */
export interface LocalizedText {
  /** The English template, `%@` for each value: the translation key. */
  key: string;
  args: string[];
  /** `key` filled with `args`: what English readers see. */
  text: string;
}

/** Fills `%@` (or `%1$@`) in `template` with `args`, as iOS and the Android app do. */
export function formatTemplate(template: string, args: readonly string[]): string {
  let next = 0;
  return template.replace(/%(?:(\d+)\$)?@|%%/g, (match: string, position: string | undefined) => {
    if (match === '%%') return '%';
    const index = position ? Number(position) - 1 : next++;
    return args[index] ?? '';
  });
}

/** The one place an alert's English is made from its template, so the two never drift apart. */
export function localized(key: string, ...args: Array<string | number>): LocalizedText {
  const values = args.map(String);
  return { key, args: values, text: formatTemplate(key, values) };
}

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

export function platformText(platform: string, station: string, changed: boolean): LocalizedText {
  return changed ? localized('Platform changed to %@ at %@', platform, station) : localized('Platform %@ at %@', platform, station);
}

export function delayText(view: JourneyView): LocalizedText {
  const late = Math.max(0, view.delayMinutes);
  const upcoming = view.status === 'upcoming';
  const station = upcoming ? view.from.name : view.to.name;
  const time = clockTime(upcoming ? view.departureMs : view.arrivalMs);
  if (late === 0) {
    return upcoming
      ? localized('Now running on time. Departs %@ at %@.', station, time)
      : localized('Now running on time. Arrives %@ at %@.', station, time);
  }
  return upcoming
    ? localized('Running %@ min late. Departs %@ at %@.', late, station, time)
    : localized('Running %@ min late. Arrives %@ at %@.', late, station, time);
}

export const cancelledText = (date: string): LocalizedText => localized('Cancelled for the journey on %@.', shortDate(date));

/** The alert that comes with a Live Activity the server starts. */
export function startText(view: JourneyView): LocalizedText {
  return view.status === 'upcoming'
    ? localized('Leaves %@ at %@. Follow it live on your Lock Screen.', view.from.name, clockTime(view.departureMs))
    : localized('On its way to %@. Follow it live on your Lock Screen.', view.to.name);
}

export function arrivalText(view: JourneyView, nowMs: number): LocalizedText {
  const minutes = Math.max(1, Math.round((view.arrivalMs - nowMs) / MINUTE_MS));
  const platform = view.to.platform;
  return platform
    ? localized('Arriving at %@ in about %@ min. Platform %@.', view.to.name, minutes, platform)
    : localized('Arriving at %@ in about %@ min.', view.to.name, minutes);
}

export function chartText(passengers: ReadonlyArray<{ coach: string | null; berth: number | null; currentStatus: string }>): LocalizedText {
  const seats = passengers.map((passenger) =>
    passenger.coach ? `${passenger.coach}${passenger.berth === null ? '' : ` ${passenger.berth}`}` : passenger.currentStatus,
  );
  const [only] = seats;
  if (seats.length === 1 && only !== undefined) {
    const passenger = passengers[0]!;
    if (passenger.coach && passenger.berth !== null) return localized('Chart prepared. Coach %@, berth %@.', passenger.coach, passenger.berth);
    return localized('Chart prepared. %@.', only);
  }
  // Seats and booking statuses are codes (`B2 34, B3 12`, `WL 5`).
  return seats.length > 0 ? localized('Chart prepared. %@.', seats.join(', ')) : localized('Chart prepared.');
}

/**
 * The time until `ms` (at least a minute) as a template piece and its values:
 * `25 min`, `1 h`, `2 h 10 min`. Each piece makes templates of its own.
 */
function timeUntil(ms: number, nowMs: number): { piece: '%@ min' | '%@ h' | '%@ h %@ min'; args: number[] } {
  const minutes = Math.max(1, Math.round((ms - nowMs) / MINUTE_MS));
  if (minutes < 60) return { piece: '%@ min', args: [minutes] };
  const rest = minutes % 60;
  const hours = Math.floor(minutes / 60);
  return rest === 0 ? { piece: '%@ h', args: [hours] } : { piece: '%@ h %@ min', args: [hours, rest] };
}

/** `6 min late` or `on time` as a template piece and its values. */
const lateness = (delayMinutes: number): { piece: '%@ min late' | 'on time'; args: number[] } =>
  delayMinutes > 0 ? { piece: '%@ min late', args: [Math.round(delayMinutes)] } : { piece: 'on time', args: [] };

/** About 30 minutes before the arrival at `toCode` (the `arrival` preference). */
export function approachingText(view: JourneyView, nowMs: number): LocalizedText {
  const until = timeUntil(view.arrivalMs, nowMs);
  return localized(`About ${until.piece} to %@. Due at %@.`, ...until.args, view.to.name, clockTime(view.arrivalMs));
}

/** The train left the user's boarding station (the `journey` preference). */
export function departedText(view: JourneyView): LocalizedText {
  const late = lateness(view.from.delayMinutes);
  return localized(
    `Left %@ at %@, ${late.piece}. Arrives %@ at %@.`,
    view.from.name,
    clockTime(view.departureMs),
    ...late.args,
    view.to.name,
    clockTime(view.arrivalMs),
  );
}

/** The user's station is the next stop (the `journey` preference). */
export function nextStopText(view: JourneyView, nowMs: number): LocalizedText {
  const until = timeUntil(view.arrivalMs, nowMs);
  const platform = view.to.platform;
  return platform
    ? localized(`Next stop: %@, about ${until.piece}. Platform %@.`, view.to.name, ...until.args, platform)
    : localized(`Next stop: %@, about ${until.piece}.`, view.to.name, ...until.args);
}

// ---- Friends' trains. The title names the friend; the body names the train.

export interface FriendAlertText {
  title: LocalizedText;
  body: LocalizedText;
}

export function friendArrivedText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  const late = lateness(view.to.delayMinutes);
  return {
    title: localized("%@'s train has arrived", friend),
    body: localized(`%@ reached %@ at %@, ${late.piece}.`, alertTitle(train), view.to.name, clockTime(view.arrivalMs), ...late.args),
  };
}

export function friendDepartedText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  const late = lateness(view.from.delayMinutes);
  return {
    title: localized("%@'s train has left", friend),
    body: localized(
      `%@ left %@ at %@, ${late.piece}. Due in %@ at %@.`,
      alertTitle(train),
      view.from.name,
      clockTime(view.departureMs),
      ...late.args,
      view.to.name,
      clockTime(view.arrivalMs),
    ),
  };
}

export function friendApproachingText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView, nowMs: number): FriendAlertText {
  const until = timeUntil(view.arrivalMs, nowMs);
  return {
    title: localized("%@'s train is nearly there", friend),
    body: localized(`%@ is due in %@ at %@, in about ${until.piece}.`, alertTitle(train), view.to.name, clockTime(view.arrivalMs), ...until.args),
  };
}

export function friendDelayText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView): FriendAlertText {
  const late = Math.max(0, view.delayMinutes);
  const upcoming = view.status === 'upcoming';
  const when = upcoming ? 'Leaves %@ at %@.' : 'Due in %@ at %@.';
  const whenArgs = upcoming ? [view.from.name, clockTime(view.departureMs)] : [view.to.name, clockTime(view.arrivalMs)];
  return late === 0
    ? { title: localized("%@'s train is on time", friend), body: localized(`%@ is back on time. ${when}`, alertTitle(train), ...whenArgs) }
    : {
        title: localized("%@'s train is running late", friend),
        body: localized(`%@ is running %@ min late. ${when}`, alertTitle(train), late, ...whenArgs),
      };
}

export function friendCancelledText(friend: string, train: Pick<Train, 'number' | 'name'>, date: string): FriendAlertText {
  return { title: localized("%@'s train is cancelled", friend), body: localized('%@ on %@ is cancelled.', alertTitle(train), shortDate(date)) };
}

export function friendPlatformText(friend: string, train: Pick<Train, 'number' | 'name'>, view: JourneyView, changed: boolean): FriendAlertText {
  const platform = view.to.platform ?? '';
  return {
    title: localized("Platform for %@'s train", friend),
    body: changed
      ? localized('Platform changed to %@ at %@ for %@.', platform, view.to.name, alertTitle(train))
      : localized('Platform %@ at %@ for %@.', platform, view.to.name, alertTitle(train)),
  };
}
