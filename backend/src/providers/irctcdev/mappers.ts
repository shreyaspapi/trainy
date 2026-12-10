/**
 * Pure functions from irctc.dev response bodies to Trainy domain types. No I/O
 * and no clock: anything time-dependent is passed in.
 *
 * Verified against real responses (December 2026, trimmed under
 * `test/fixtures/irctcdev`): schedule, live train status (a run that had not
 * started and one under way), live station board, station search, trains
 * between, train search by name. PNR and cancellations follow the
 * documentation only and are marked `UNVERIFIED against live API`.
 *
 * What irctc.dev does not have, so the router asks the next provider:
 * track geometry, coach formation, PNR confirmation chance, punctuality
 * history. Fields it lacks are left `null`: platforms in the schedule, the
 * train's position and speed, station codes in the live status (matched by
 * name later, see `resolveLiveStops`), fares and availability in the between list.
 */
import { knownStationName } from '../../data/directory.js';
import type { PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import { UpstreamUnavailableError } from '../../domain/errors.js';
import type {
  BoardEntry,
  BoardEntryState,
  LiveSnapshot,
  LiveStopState,
  LiveStopUpdate,
  StationBoardData,
  Timetable,
  TimetableStop,
  TrainDisruption,
} from '../../domain/model.js';
import { berthTypeName, classNameFor, normaliseTicketStatus, parseFare } from '../../domain/pnr.js';
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  addDays,
  isValidDate,
  istDateOf,
  istMidnightMs,
  offsetToMs,
  parseClockTime,
  parseIsoToMs,
  toIstIso,
} from '../../domain/time.js';
import type {
  IdCancelledBody,
  IdLiveData,
  IdPnrBody,
  IdScheduleBody,
  IdStationLiveBody,
  IdStationSearchBody,
  IdTrainNameSearchBody,
  IdTrainsBetweenBody,
} from './schemas.js';

const UNREADABLE = 'The rail data provider sent a response we could not read.';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const upper = (code: string): string => code.trim().toUpperCase();

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const toNumber = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
};

const pad = (value: number): string => String(value).padStart(2, '0');

/** `MUMBAI CENTRAL` → `Mumbai Central`. Names that already have lower case are kept. */
export function displayName(name: string): string {
  if (name !== name.toUpperCase()) return name.trim();
  return name
    .trim()
    .toLowerCase()
    .replace(/(^|[\s.(/-])([a-z])/g, (_match, before: string, letter: string) => before + letter.toUpperCase());
}

/** Directory name when known (consistent across providers), else the payload's, else the code. */
function stationRef(code: string, name?: string | null): StationRef {
  const stationCode = upper(code);
  const own = clean(name);
  return { code: stationCode, name: knownStationName(stationCode) ?? (own ? displayName(own) : stationCode) };
}

const platformText = (value: string | number | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === '' || text === '-' || text === '--' ? null : text;
};

// ---------------------------------------------------------------- schedule

/** `GET /api/v1/trains/{trainNo}` → date-independent timetable (no platforms, no formation). */
export function mapTimetable(body: IdScheduleBody): Timetable {
  const data = body.data;
  const stations = [...data.stations].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const lastIndex = stations.length - 1;
  if (lastIndex < 1) throw new UpstreamUnavailableError(UNREADABLE);

  let cursor = 0;
  /** Offset from a minute-of-day and a day offset, never running backwards. */
  const offset = (minuteOfDay: number | null, day: number | null | undefined): number | null => {
    if (minuteOfDay === null) return null;
    let value = (day !== null && day !== undefined && day >= 0 ? day : Math.floor(cursor / 1440)) * 1440 + minuteOfDay;
    while (value < cursor) value += 1440;
    cursor = value;
    return value;
  };

  const stops = stations.map((station, index): TimetableStop => {
    const arrivalMinute = station.arrivalMin ?? parseClockTime(station.arrival);
    const departureMinute = station.departureMin ?? parseClockTime(station.departure);
    // The origin has no arrival and the terminus no departure, whatever the payload says.
    const arrival = index === 0 ? null : offset(arrivalMinute ?? (index === lastIndex ? departureMinute : null), station.arrivalDayOffset ?? station.dayOffset);
    const departure = index === lastIndex ? null : offset(departureMinute ?? (index === 0 ? arrivalMinute : null), station.dayOffset);
    return {
      code: upper(station.code),
      name: stationRef(station.code, station.name).name,
      lat: station.lat ?? null,
      lon: station.lng ?? null,
      distanceKm: toNumber(station.distanceKm),
      arrivalOffsetMinutes: arrival,
      departureOffsetMinutes: departure,
      platform: platformText(station.platform),
    };
  });

  const first = stops[0]!;
  const last = stops[lastIndex]!;
  if (first.departureOffsetMinutes === null || last.arrivalOffsetMinutes === null) {
    throw new UpstreamUnavailableError(UNREADABLE);
  }

  return {
    number: data.trainNo.trim(),
    name: data.trainName.trim(),
    from: stationRef(first.code, first.name),
    to: stationRef(last.code, last.name),
    distanceKm: toNumber(data.totalDistance) ?? last.distanceKm,
    durationMinutes: last.arrivalOffsetMinutes - first.departureOffsetMinutes,
    stops,
    formation: [],
    runningDays: (data.runningDays ?? []).map((day) => day.trim().slice(0, 3).toUpperCase()).filter(Boolean),
  };
}

/** `GET /api/v1/trains/{trainNo}` → one search hit, for a query that is a full train number. */
export function mapScheduleToSummary(body: IdScheduleBody): TrainSummary[] {
  return [{ number: body.data.trainNo.trim(), name: body.data.trainName.trim() }];
}

// ---------------------------------------------------------------- search

/** `GET /api/v1/trains/search/name?name=` → number and name. Numbers are not searchable here. */
export function mapTrainSearch(body: IdTrainNameSearchBody): TrainSummary[] {
  return body.data
    .map((train) => ({ number: train.trainNo.trim(), name: train.trainName.trim() }))
    .filter((train) => train.number !== '' && train.name !== '');
}

/** `GET /api/v1/trains/stations?q=` → code and name. */
export function mapStationSearch(body: IdStationSearchBody): StationRef[] {
  return body.data.filter((station) => station.code.trim() !== '').map((station) => stationRef(station.code, station.name));
}

// ---------------------------------------------------------------- live status

/** `10-Dec` (no year) → `YYYY-MM-DD`, taking the year that puts it closest to `near`. */
export function resolveDayMonth(value: string | null | undefined, near: string): string | null {
  const match = /^(\d{1,2})[-\s]([A-Za-z]{3})/.exec(value?.trim() ?? '');
  if (!match || !isValidDate(near)) return null;
  const month = MONTHS.indexOf(match[2]!.toUpperCase());
  if (month < 0) return null;
  const year = Number(near.slice(0, 4));
  const candidates = [year - 1, year, year + 1]
    .map((y) => `${y}-${pad(month + 1)}-${pad(Number(match[1]))}`)
    .filter(isValidDate);
  const nearMs = istMidnightMs(near);
  candidates.sort((a, b) => Math.abs(istMidnightMs(a) - nearMs) - Math.abs(istMidnightMs(b) - nearMs));
  return candidates[0] ?? null;
}

/** `10 Dec 2026 12:28` (IST wall clock) → epoch ms. */
export function parseIstWallClock(value: string | null | undefined): number | null {
  const match = /^(\d{1,2})\s+([A-Za-z]{3})\w*\s+(\d{4})\s+(\d{1,2}):(\d{2})/.exec(value?.trim() ?? '');
  if (!match) return null;
  const month = MONTHS.indexOf(match[2]!.toUpperCase());
  const date = `${match[3]}-${pad(month + 1)}-${pad(Number(match[1]))}`;
  const minutes = parseClockTime(`${match[4]}:${match[5]}`);
  if (month < 0 || !isValidDate(date) || minutes === null) return null;
  return offsetToMs(date, minutes);
}

const LIVE_STOP_STATES: Record<string, LiveStopState> = { passed: 'departed', upcoming: 'upcoming', skipped: 'skipped', cancelled: 'skipped' };

/** State of the stop marked "current", read from `locationStatus` ("departed from", "arrived at", ...). */
function currentStopState(locationStatus: string | null): LiveStopState {
  return locationStatus && /depart|left|cross|pass/i.test(locationStatus) ? 'departed' : 'at_station';
}

/**
 * `GET /api/v1/live/{trainNo}?date=` → live snapshot of the run starting on
 * `requestedDate`. `null` when the answer has no stops to go by.
 *
 * Real answers name stops without codes, give actual times for passed stops
 * and estimates for the rest (scheduled times while the run has not started),
 * and may list the last reported place even where the train does not stop.
 * They carry no position or speed.
 */
export function mapLiveStatus(data: IdLiveData | null | undefined, requestedDate: string): LiveSnapshot | null {
  const raw = data?.stops ?? [];
  if (!data || raw.length === 0 || !isValidDate(requestedDate)) return null;

  // The run's start date is the calendar date of the first stop; it should be the one asked for.
  const startDate = resolveDayMonth(raw[0]!.date, requestedDate) ?? requestedDate;
  const locationStatus = clean(data.locationStatus);

  const stops = raw.map((stop): LiveStopUpdate => {
    const day = stop.day !== null && stop.day !== undefined && stop.day >= 1 ? stop.day : 1;
    const date = resolveDayMonth(stop.date, startDate) ?? addDays(startDate, day - 1);
    const arrivalMinutes = parseClockTime(stop.arrives);
    const departureMinutes = parseClockTime(stop.departs);
    const arrivalMs = arrivalMinutes === null ? null : offsetToMs(date, arrivalMinutes);
    // A departure clock earlier than the arrival's is after midnight.
    const departureMs =
      departureMinutes === null
        ? null
        : offsetToMs(date, departureMinutes) + (arrivalMinutes !== null && departureMinutes < arrivalMinutes ? DAY_MS : 0);
    const status = clean(stop.status)?.toLowerCase() ?? null;
    return {
      code: clean(stop.stationCode) ? upper(stop.stationCode!) : null,
      name: clean(stop.stationName),
      distanceKm: toNumber(stop.distanceKm),
      state: status === 'current' ? currentStopState(locationStatus) : status ? (LIVE_STOP_STATES[status] ?? null) : null,
      expectedArrival: arrivalMs === null ? null : toIstIso(arrivalMs),
      expectedDeparture: departureMs === null ? null : toIstIso(departureMs),
      delayMinutes: stop.delayMin === null || stop.delayMin === undefined ? null : Math.round(stop.delayMin),
      platform: platformText(stop.platform),
    };
  });

  const states = stops.map((stop) => stop.state);
  const last = stops[stops.length - 1]!;
  let status: LiveSnapshot['status'];
  if (locationStatus && /cancel/i.test(locationStatus)) status = 'cancelled';
  else if (locationStatus && /yet to start|not started|not yet/i.test(locationStatus)) status = 'not_started';
  else if (last.state === 'departed' || (last.state === 'at_station' && raw[raw.length - 1]!.status === 'current')) status = 'arrived';
  else if (states.some((state) => state === 'departed' || state === 'at_station')) status = 'running';
  else status = 'not_started';

  // "departed from" + "Vambori" → "Departed from Vambori": names the place even between stops.
  const current = clean(data.currentLocation);
  const phrase = (locationStatus ?? 'at').toLowerCase();
  const description = status === 'running' && current ? `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} ${current}` : null;

  const updatedMs = parseIstWallClock(data.lastUpdated) ?? parseIsoToMs(data.updatedAt);
  const delay = data.currentDelayMin;
  // The stop marked "current" is the reported place, often one where the train does not stop.
  const currentStop = raw.find((stop) => clean(stop.status)?.toLowerCase() === 'current');
  const locationName = clean(currentStop?.stationName) ?? current;
  return {
    startDate,
    status,
    // irctc.dev reports no position or speed; the service places the train at its last stop.
    lat: null,
    lon: null,
    speedKmh: null,
    delayMinutes: delay === null || delay === undefined ? null : Math.round(delay),
    // Hints need codes, which this payload does not have; stop states decide instead.
    lastStationCode: null,
    nextStationCode: null,
    description,
    updatedAt: updatedMs === null ? null : toIstIso(updatedMs),
    stops,
    location:
      status === 'running' && locationName
        ? {
            code: clean(currentStop?.stationCode) ? upper(currentStop!.stationCode!) : null,
            name: locationName,
            distanceKm: toNumber(currentStop?.distanceKm),
          }
        : null,
  };
}

/** How long after its scheduled end a run may still be on the way (delays). */
const RUN_SLACK_MS = 6 * HOUR_MS;

/**
 * Whether the previous day's run of a train may still be on the way at
 * `nowMs`, judged from today's (not yet started) run: same timetable, one day earlier.
 */
export function previousRunMayBeRunning(today: LiveSnapshot, nowMs: number): boolean {
  if (today.status !== 'not_started') return false;
  const first = parseIsoToMs(today.stops[0]?.expectedDeparture);
  const last = parseIsoToMs(today.stops[today.stops.length - 1]?.expectedArrival);
  if (first === null || last === null || last <= first) return false;
  const previousStart = first - DAY_MS;
  return previousStart <= nowMs && nowMs <= last - DAY_MS + RUN_SLACK_MS;
}

// ---------------------------------------------------------------- station board

/** A board clock time: minutes since midnight and whether it is an estimate (`12:16*`). */
function boardClock(value: string | null | undefined): { minutes: number; estimated: boolean } | null {
  const text = clean(value);
  if (!text) return null;
  const minutes = parseClockTime(text.replace(/\*+$/, ''));
  return minutes === null ? null : { minutes, estimated: text.endsWith('*') };
}

/** The instant of an IST clock time closest to `nearMs` (within ±12 h). */
function nearestInstant(minutes: number, nearMs: number): number {
  const day = istMidnightMs(istDateOf(nearMs));
  const candidates = [day - DAY_MS, day, day + DAY_MS].map((midnight) => midnight + minutes * MINUTE_MS);
  return candidates.reduce((best, candidate) => (Math.abs(candidate - nearMs) < Math.abs(best - nearMs) ? candidate : best));
}

/**
 * `GET /api/v1/live/station/{code}?hours=` → station board entries.
 * Times are bare `HH:MM`; each is placed on the date that puts it closest to
 * the board's `queryTime` (or `nowMs`), the scheduled time closest to the
 * expected one. A time without `*` is an actual time.
 */
export function mapStationBoard(body: IdStationLiveBody, stationCode: string, nowMs: number): StationBoardData {
  const now = parseIsoToMs(body.queryTime) ?? nowMs;
  const entries: BoardEntry[] = [];

  for (const train of body.trains) {
    const sides = [train.arrival ?? null, train.departure ?? null].map((side) => {
      if (!side) return null;
      const scheduled = boardClock(side.scheduled);
      if (!scheduled) return null;
      const expectedClock = boardClock(side.actualOrEstimated);
      const expectedMs = expectedClock ? nearestInstant(expectedClock.minutes, now) : null;
      const scheduledMs = nearestInstant(scheduled.minutes, expectedMs ?? now);
      return {
        scheduledMs,
        expectedMs,
        actual: expectedClock !== null && !expectedClock.estimated,
        delay: side.delayMinutes === null || side.delayMinutes === undefined ? null : Math.round(side.delayMinutes),
        status: clean(side.status)?.toUpperCase() ?? '',
      };
    });
    const [arrival, departure] = sides as [(typeof sides)[number], (typeof sides)[number]];
    if (!arrival && !departure) continue;

    let state: BoardEntryState = 'upcoming';
    if ([arrival, departure].some((side) => side?.status.includes('CANCEL'))) state = 'cancelled';
    else if (departure && (departure.status === 'DEPARTED' || (departure.actual && departure.expectedMs !== null && departure.expectedMs <= now))) state = 'departed';
    else if (arrival && (arrival.status === 'ARRIVED' || (arrival.actual && arrival.expectedMs !== null && arrival.expectedMs <= now))) state = departure ? 'at_station' : 'departed';

    const [originCode, destinationCode] = (clean(train.route) ?? '').split('-').map((code) => code.trim());
    const here = upper(body.stationCode ?? stationCode);
    const platform = typeof train.platform === 'object' && train.platform !== null ? train.platform.number : train.platform;
    const cancelled = state === 'cancelled';
    const expected = (side: typeof arrival): string | null => {
      if (!side || cancelled) return null;
      if (side.expectedMs !== null) return toIstIso(side.expectedMs);
      return side.delay === null ? null : toIstIso(side.scheduledMs + side.delay * MINUTE_MS);
    };

    entries.push({
      trainNumber: train.trainNo.trim(),
      trainName: clean(train.trainName) ?? train.trainNo.trim(),
      // `route` is "ORIGIN-DESTINATION"; names come from the directory, else the code.
      origin: stationRef(originCode || here),
      destination: stationRef(destinationCode || here),
      platform: cancelled ? null : platformText(platform),
      state,
      scheduledArrival: arrival ? toIstIso(arrival.scheduledMs) : null,
      scheduledDeparture: departure ? toIstIso(departure.scheduledMs) : null,
      expectedArrival: expected(arrival),
      expectedDeparture: expected(departure),
      delayMinutes: cancelled ? null : ((departure ?? arrival)?.delay ?? null),
    });
  }

  return { station: stationRef(body.stationCode ?? stationCode, body.stationName), entries };
}

// ---------------------------------------------------------------- trains between

/** Weekday (`MON`..`SUN`) of a `YYYY-MM-DD` date. */
function weekdayOf(date: string): string {
  return WEEKDAYS[new Date(istMidnightMs(date) + 330 * MINUTE_MS).getUTCDay()]!;
}

/**
 * `GET /api/v1/trains/search?from&to&date` → trains between two stations.
 * `date` is the departure date at `from`. Trains whose running days exclude
 * that date are dropped (running days count from the train's origin, so the
 * `fromStationDayOffset` is taken back first). No fares, availability or delay figures.
 */
export function mapTrainsBetween(body: IdTrainsBetweenBody, date: string): TrainBetween[] {
  const trains: TrainBetween[] = [];
  for (const item of body.data) {
    const departureMinutes = parseClockTime(item.departure);
    if (departureMinutes === null) continue;

    const days = (item.runningDays ?? []).map((day) => day.trim().slice(0, 3).toUpperCase()).filter(Boolean);
    const originDate = addDays(date, -Math.max(0, item.fromStationDayOffset ?? 0));
    if (days.length > 0 && days.length < 7 && !days.includes(weekdayOf(originDate))) continue;

    const departureMs = offsetToMs(date, departureMinutes);
    let durationMinutes = toNumber(item.durationMin);
    if (durationMinutes === null || durationMinutes <= 0) {
      const arrivalMinutes = parseClockTime(item.arrival);
      if (arrivalMinutes === null) continue;
      const gap =
        item.fromStationDayOffset !== null && item.fromStationDayOffset !== undefined && item.toStationDayOffset !== null && item.toStationDayOffset !== undefined
          ? Math.max(0, item.toStationDayOffset - item.fromStationDayOffset)
          : arrivalMinutes < departureMinutes
            ? 1
            : 0;
      durationMinutes = gap * 1440 + arrivalMinutes - departureMinutes;
      if (durationMinutes <= 0) continue;
    }
    durationMinutes = Math.round(durationMinutes);

    trains.push({
      number: item.trainNo.trim(),
      name: item.trainName.trim(),
      startDate: originDate,
      departure: toIstIso(departureMs),
      arrival: toIstIso(departureMs + durationMinutes * MINUTE_MS),
      durationMinutes,
      averageDelayMinutes: null,
      classes: (item.classes ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : entry.code).trim().toUpperCase())
        .filter(Boolean)
        .map((code) => ({ code, status: null, fare: null })),
    });
  }
  return trains.sort((a, b) => a.departure.localeCompare(b.departure));
}

// ---------------------------------------------------------------- PNR

/** `Nov 23, 2026 10:05:00 AM`, `2026-11-23` or `23-11-2026` → `YYYY-MM-DD`. */
export function parseJourneyDate(value: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return isValidDate(iso[0]) ? iso[0] : null;
  const dmy = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(text);
  if (dmy) {
    const date = `${dmy[3]}-${pad(Number(dmy[2]))}-${pad(Number(dmy[1]))}`;
    return isValidDate(date) ? date : null;
  }
  const words = /^([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+(\d{4})/.exec(text);
  if (words) {
    const month = MONTHS.indexOf(words[1]!.toUpperCase());
    const date = `${words[3]}-${pad(month + 1)}-${pad(Number(words[2]))}`;
    return month >= 0 && isValidDate(date) ? date : null;
  }
  return null;
}

const BERTHS: Record<string, string> = {
  'LOWER BERTH': 'Lower',
  'MIDDLE BERTH': 'Middle',
  'UPPER BERTH': 'Upper',
  'SIDE LOWER': 'Side Lower',
  'SIDE LOWER BERTH': 'Side Lower',
  'SIDE MIDDLE': 'Side Middle',
  'SIDE UPPER': 'Side Upper',
  'SIDE UPPER BERTH': 'Side Upper',
  'WINDOW SIDE': 'Window Side',
};

function berthType(berth: string | null | undefined, raw: string | null | undefined): string | null {
  const text = clean(berth)?.toUpperCase();
  if (text) return BERTHS[text] ?? berthTypeName(text.length <= 2 ? text : null) ?? displayName(text);
  const code = clean(raw)?.split('/')[3];
  return berthTypeName(code);
}

const pnrStation = (value: { code: string; name?: string | null | undefined } | string | null | undefined): StationRef | null => {
  if (!value) return null;
  return typeof value === 'string' ? (clean(value) ? stationRef(value) : null) : stationRef(value.code, value.name);
};

/**
 * `GET /api/v1/pnr/{pnr}` → PNR status (without the confirmation chance).
 * UNVERIFIED against live API: written from the documented example only (no real PNR
 * was used). `from` is taken as the boarding station (its time equals `journeyDate`),
 * `status` as the current status and, without a separate `bookingStatus`, also the booking status.
 */
export function mapPnrStatus(body: IdPnrBody): PnrStatus {
  const data = body.data;
  const date = parseJourneyDate(data.journeyDate);
  const from = pnrStation(data.from);
  const to = pnrStation(data.to);
  if (!/^\d{10}$/.test(data.pnr) || !date || !from || !to) throw new UpstreamUnavailableError(UNREADABLE);

  const classCode = data.class.trim().toUpperCase();
  const chart = data.chartStatus;
  const chartPrepared = typeof chart === 'boolean' ? chart : !!chart && /prepared/i.test(chart) && !/not/i.test(chart);

  return {
    pnr: data.pnr,
    trainNumber: data.trainNumber.trim(),
    trainName: data.trainName.trim(),
    date,
    from,
    to,
    boarding: pnrStation(data.boardingPoint) ?? from,
    classCode,
    className: classNameFor(classCode),
    chartPrepared,
    fare: parseFare(data.fare ?? data.bookingFare),
    passengers: data.passengers.map((passenger, position) => {
      const current = normaliseTicketStatus(clean(passenger.currentStatus) ?? clean(passenger.status) ?? clean(passenger.raw) ?? '') || 'UNKNOWN';
      const booking = normaliseTicketStatus(clean(passenger.bookingStatus) ?? '') || current;
      const berth = toNumber(passenger.seat ?? passenger.berthNumber);
      return {
        index: passenger.number && passenger.number >= 1 ? passenger.number : position + 1,
        bookingStatus: booking,
        currentStatus: current,
        coach: clean(passenger.coach),
        berth: berth !== null && berth > 0 ? Math.round(berth) : null,
        berthType: berthType(passenger.berth, passenger.raw),
        confirmed: /^(CNF|CONFIRM)/i.test(current),
      };
    }),
    confirmationChance: null,
  };
}

// ---------------------------------------------------------------- cancellations

/**
 * `GET /api/v1/trains/cancelled` → one disruption per cancelled train.
 * UNVERIFIED against live API: written from the documented example.
 */
export function mapDisruptions(body: IdCancelledBody): TrainDisruption[] {
  return body.trains.map((train) => {
    const partial = train.isPartial === true || /PARTIAL/i.test(train.cancellationType ?? '');
    const start = train.startDate ? parseJourneyDate(train.startDate) : null;
    const run = start ? ` on the run starting ${start}` : '';
    const from = clean(train.cancelledFromStation);
    const to = clean(train.cancelledToStation);
    const detail =
      partial && from && to
        ? `Cancelled between ${stationRef(from).name} and ${stationRef(to).name}${run}.`
        : `${partial ? 'Partly cancelled' : 'Cancelled'}${run}.`;
    return { trainNumber: train.trainNumber.trim(), title: partial ? 'Partially cancelled' : 'Cancelled', detail };
  });
}
