/**
 * Pure functions from RailRadar payloads (the `data` member of the envelope)
 * to Trainy domain types. No I/O, no clock: everything they need is passed in.
 *
 * Every mapping follows the public documentation at https://railradar.in/docs
 * and its example responses (saved under `test/fixtures/railradar`). None of
 * them has been run against the live API, because no API key was available
 * when this was written. Places where the documentation leaves the meaning of
 * a field open are marked `UNVERIFIED against live API` with the assumption made.
 */
import { knownStationName } from '../../data/directory.js';
import type { PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import { NotFoundError, UpstreamUnavailableError } from '../../domain/errors.js';
import { isLonLat } from '../../domain/geo.js';
import type {
  BoardEntry,
  BoardEntryState,
  LiveSnapshot,
  LiveStopState,
  LiveStopUpdate,
  LonLat,
  PassingPoint,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TimetableStop,
  TrainDisruption,
} from '../../domain/model.js';
import { berthTypeName, clampChance, classNameFor, normaliseTicketStatus, parseFare } from '../../domain/pnr.js';
import {
  MINUTE_MS,
  addDays,
  isValidDate,
  normaliseToIstIso,
  offsetToMs,
  parseClockTime,
  parseIsoToMs,
  toIstIso,
} from '../../domain/time.js';
import type {
  RrCoachCompositionData,
  RrDelayData,
  RrExceptionsData,
  RrLiveData,
  RrPnrData,
  RrPnrPredictionData,
  RrRouteData,
  RrScheduleData,
  RrStationCoachPositionData,
  RrStationLiveData,
  RrStationRef,
  RrStationSearchData,
  RrTrainSearchData,
  RrTrainsBetweenData,
} from './schemas.js';

const UNREADABLE = 'The rail data provider sent a response we could not read.';

const upper = (code: string): string => code.trim().toUpperCase();

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const platformText = (value: string | number | null | undefined): string | null =>
  value === null || value === undefined ? null : text(String(value));

const wholeNumber = (value: number | null | undefined): number | null =>
  value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value);

const coordinate = (value: number | null | undefined): number | null =>
  value === null || value === undefined || !Number.isFinite(value) ? null : value;

/** Name from the payload, else from the built-in directory, else the code itself. */
function stationRef(code: string, name?: string | null): StationRef {
  const stationCode = upper(code);
  return { code: stationCode, name: text(name) ?? knownStationName(stationCode) ?? stationCode };
}

const toStationRef = (station: RrStationRef): StationRef => stationRef(station.code, station.name);

/** `ENG-LPR-A5-A4` → `['ENG', 'LPR', 'A5', 'A4']`. */
export function splitFormation(coachPosition: string | null | undefined): string[] {
  if (!coachPosition) return [];
  return coachPosition
    .split('-')
    .map((coach) => coach.trim())
    .filter(Boolean);
}

/**
 * Timetable offset of an `HH:MM` time. Uses the documented journey day when
 * present; otherwise picks the first day that does not run backwards in time.
 */
function resolveOffset(
  clock: string | null | undefined,
  day: number | null | undefined,
  notBefore: number,
): number | null {
  const minutes = parseClockTime(clock);
  if (minutes === null) return null;
  if (day !== null && day !== undefined && Number.isInteger(day) && day >= 1) return (day - 1) * 1440 + minutes;
  let offset = Math.floor(notBefore / 1440) * 1440 + minutes;
  if (offset < notBefore) offset += 1440;
  return offset;
}

/**
 * Stations without a stop, grouped by the halt they follow (aligned with
 * `halts`). A station is kept only when it lies strictly between its two halts
 * by distance, so it can be timed and placed; others are left out.
 */
function passingPoints(route: RrScheduleData['route'], halts: RrScheduleData['route']): PassingPoint[][] {
  const groups: PassingPoint[][] = halts.map(() => []);
  let haltIndex = -1;
  for (const entry of route) {
    if (entry.isHalt !== false) {
      haltIndex += 1;
      continue;
    }
    const from = halts[haltIndex];
    const to = halts[haltIndex + 1];
    const km = coordinate(entry.distance);
    const fromKm = coordinate(from?.distance);
    const toKm = coordinate(to?.distance);
    if (!from || !to || km === null || fromKm === null || toKm === null || km <= fromKm || km >= toKm) continue;
    groups[haltIndex]!.push({
      code: upper(entry.station.code),
      name: toStationRef(entry.station).name,
      lat: coordinate(entry.station.lat),
      lon: coordinate(entry.station.lng),
      distanceKm: km,
    });
  }
  return groups;
}

/**
 * `GET /v1/trains/{number}` (the full route) → date-independent timetable.
 * Halts make the stops; the stations in between where the train does not stop
 * (`isHalt: false`) hang off the halt before them as `passing`.
 */
export function mapTimetable(data: RrScheduleData): Timetable {
  const route = [...data.route].sort((a, b) => a.sequence - b.sequence);
  // UNVERIFIED against live API: an entry without `isHalt` is taken as a halt, as before.
  const halts = route.filter((stop) => stop.isHalt !== false);
  const lastIndex = halts.length - 1;
  if (lastIndex < 1) throw new UpstreamUnavailableError(UNREADABLE);
  const passing = passingPoints(route, halts);

  let cursor = 0;
  const stops = halts.map((stop, index): TimetableStop => {
    // The origin has no arrival and the terminus no departure, whatever the payload says.
    const arrival =
      index === 0 ? null : resolveOffset(stop.arrival ?? (index === lastIndex ? stop.departure : null), stop.arrivalDay, cursor);
    if (arrival !== null) cursor = arrival;
    const departure =
      index === lastIndex ? null : resolveOffset(stop.departure ?? (index === 0 ? stop.arrival : null), stop.departureDay, cursor);
    if (departure !== null) cursor = departure;
    return {
      code: upper(stop.station.code),
      name: toStationRef(stop.station).name,
      lat: coordinate(stop.station.lat),
      lon: coordinate(stop.station.lng),
      distanceKm: coordinate(stop.distance),
      arrivalOffsetMinutes: arrival,
      departureOffsetMinutes: departure,
      platform: platformText(stop.platform),
      ...(passing[index]!.length > 0 ? { passing: passing[index] } : {}),
    };
  });

  const first = stops[0];
  const last = stops[lastIndex];
  if (!first || !last || first.departureOffsetMinutes === null || last.arrivalOffsetMinutes === null) {
    throw new UpstreamUnavailableError(UNREADABLE);
  }

  return {
    number: data.train.number.trim(),
    name: data.train.name.trim(),
    from: toStationRef(data.train.source),
    to: toStationRef(data.train.destination),
    distanceKm: coordinate(data.train.distance) ?? last.distanceKm,
    durationMinutes: wholeNumber(data.train.duration),
    stops,
    formation: splitFormation(data.train.coachPosition),
    runningDays: (data.train.runDays ?? []).map((day) => day.trim().slice(0, 3).toUpperCase()).filter(Boolean),
  };
}

/**
 * `GET /v1/trains/{number}/route` → `[lon, lat]` polyline.
 * `format=geojson` carries GeoJSON order (`[lng, lat]`), `format=coordinates`
 * carries `[lat, lng]`; the encoded-polyline format is not requested and yields `[]`.
 */
export function mapRouteGeometry(data: RrRouteData): LonLat[] {
  const geojson = data.geojson?.geometry?.coordinates;
  if (geojson) return geojson.filter(isLonLat).map(([lon, lat]): LonLat => [lon, lat]);
  if (data.coordinates) {
    return data.coordinates
      .map((pair): [number | undefined, number | undefined] => [pair[1], pair[0]])
      .filter(isLonLat)
      .map(([lon, lat]): LonLat => [lon, lat]);
  }
  return [];
}

const LIVE_STATES: Record<string, LiveSnapshot['status']> = {
  running: 'running',
  'not-started': 'not_started',
  completed: 'arrived',
  cancelled: 'cancelled',
};

const STOP_STATES: Record<string, LiveStopState> = {
  departed: 'departed',
  'at-station': 'at_station',
  upcoming: 'upcoming',
  diverted: 'skipped',
  cancelled: 'skipped',
};

/** Actual/predicted time when given, else scheduled plus delay, as ISO +05:30. */
function expectedTime(
  actual: string | null | undefined,
  scheduled: string | null | undefined,
  delay: number | null | undefined,
): string | null {
  const actualIso = normaliseToIstIso(actual);
  if (actualIso) return actualIso;
  const scheduledMs = parseIsoToMs(scheduled);
  if (scheduledMs === null) return null;
  return toIstIso(scheduledMs + (wholeNumber(delay) ?? 0) * MINUTE_MS);
}

/**
 * `GET /v1/trains/{number}/live?haltsOnly=true&includeCoordinates=true` → live snapshot.
 * Returns `null` when the run cannot be interpreted (unknown status or start date).
 */
export function mapLiveStatus(data: RrLiveData): LiveSnapshot | null {
  const status = LIVE_STATES[data.status];
  if (!status || !isValidDate(data.startDate)) return null;

  const route = [...(data.route ?? [])].sort((a, b) => a.sequence - b.sequence);
  const stops = route
    .filter((stop) => stop.isHalt !== false)
    .map(
      (stop): LiveStopUpdate => ({
        code: upper(stop.stationCode),
        state: (stop.status ? STOP_STATES[stop.status] : undefined) ?? null,
        expectedArrival: expectedTime(stop.actualArrival, stop.scheduledArrival, stop.delayArrival),
        expectedDeparture: expectedTime(stop.actualDeparture, stop.scheduledDeparture, stop.delayDeparture),
        delayMinutes: wholeNumber(stop.delayDeparture ?? stop.delayArrival),
        platform: platformText(stop.platform),
      }),
    );

  const location = data.currentLocation ?? null;

  // UNVERIFIED against live API: the documented example has no `currentLocation.coordinates`
  // (the schema marks it optional). When it is missing, the position falls back to the
  // coordinates of the reported station, which the route only carries with `includeCoordinates=true`.
  let lat = coordinate(location?.coordinates?.lat);
  let lon = coordinate(location?.coordinates?.lng);
  if ((lat === null || lon === null) && location) {
    const at = route.find((stop) => upper(stop.stationCode) === upper(location.stationCode));
    lat = coordinate(at?.lat);
    lon = coordinate(at?.lng);
  }
  if (lat === null || lon === null) {
    lat = null;
    lon = null;
  }

  let description: string | null = null;
  if (status === 'running' && location) {
    const where = text(location.stationName) ?? knownStationName(location.stationCode) ?? upper(location.stationCode);
    if (location.status === 'at-station') description = `At ${where}`;
    else description = location.isHalt === false ? `Near ${where}` : `Departed ${where}`;
  }

  // UNVERIFIED against live API: `previousHalt`/`nextHalt` are assumed to be the halting
  // stops behind and ahead of the train. They are only hints here: stop statuses are
  // derived from the per-stop `status` values first.
  return {
    startDate: data.startDate,
    status,
    lat,
    lon,
    speedKmh: status === 'running' ? coordinate(location?.speedKmh) : null,
    delayMinutes: wholeNumber(data.delayMinutes ?? location?.delayMinutes),
    lastStationCode: data.previousHalt ? upper(data.previousHalt.stationCode) : null,
    nextStationCode: data.nextHalt ? upper(data.nextHalt.stationCode) : null,
    description,
    updatedAt: normaliseToIstIso(data.lastUpdatedAt),
    stops,
    // May be a station without a stop ("Near Godhra"). Placed by its distance, else by code.
    location:
      status === 'running' && location
        ? {
            code: upper(location.stationCode),
            name: text(location.stationName),
            distanceKm: coordinate(location.distanceFromOriginKm),
          }
        : null,
  };
}

/** `GET /v1/trains/{number}/coaches` → coach codes from the engine. */
export function mapFormation(data: RrCoachCompositionData): string[] {
  const fromString = splitFormation(data.coachPosition);
  if (fromString.length > 0) return fromString;
  return [...(data.rake ?? [])].sort((a, b) => a.position - b.position).map((coach) => coach.code.trim());
}

export interface CoachPositionAtStation {
  station: StationRef;
  platform: string | null;
  formation: string[];
}

/**
 * `GET /v1/trains/{number}/coaches/{station}` → platform and coach order at one station.
 * Not called by any route today: the schedule already carries the platform and
 * the coach order of every stop, and a second upstream request would waste quota.
 */
export function mapCoachPosition(data: RrStationCoachPositionData): CoachPositionAtStation {
  const formation = splitFormation(data.formation);
  return {
    station: stationRef(data.station.code, data.station.name),
    platform: platformText(data.station.platform),
    formation:
      formation.length > 0
        ? formation
        : [...(data.rake ?? [])].sort((a, b) => a.position - b.position).map((coach) => coach.code.trim()),
  };
}

/** `GET /v1/pnr/{pnr}` → PNR status (without the confirmation chance). */
export function mapPnrStatus(data: RrPnrData): PnrStatus {
  if (!/^\d{10}$/.test(data.pnrNumber) || !isValidDate(data.journey.date)) {
    throw new UpstreamUnavailableError(UNREADABLE);
  }
  const classCode = data.journey.class.trim().toUpperCase();
  const source = toStationRef(data.train.source);

  // UNVERIFIED against live API: the docs do not say whether `train.source` and
  // `train.destination` are the ticket's endpoints or the train's. `from` uses `source`,
  // `to` prefers `reservationUpto` (correct under both readings) and `boarding` uses
  // `boardingPoint`, falling back to `source`.
  // UNVERIFIED against live API: the only documented status formats are `WL/14/GN` and
  // `CNF`; other forms (RAC, cancelled, waitlist current status) follow the same pattern here.
  return {
    pnr: data.pnrNumber,
    trainNumber: data.train.number.trim(),
    trainName: data.train.name.trim(),
    date: data.journey.date,
    from: source,
    to: toStationRef(data.train.reservationUpto ?? data.train.destination),
    boarding: data.train.boardingPoint ? toStationRef(data.train.boardingPoint) : source,
    classCode,
    className: classNameFor(classCode),
    chartPrepared: data.charting.isPrepared,
    fare: parseFare(data.journey.bookingFare),
    passengers: data.passengers.map((passenger, position) => {
      const currentStatus = normaliseTicketStatus(passenger.currentStatus) || 'UNKNOWN';
      return {
        index: Number.isInteger(passenger.passengerNumber) && passenger.passengerNumber >= 1 ? passenger.passengerNumber : position + 1,
        bookingStatus: normaliseTicketStatus(passenger.bookingStatus) || 'UNKNOWN',
        currentStatus,
        coach: text(passenger.coach),
        berth: wholeNumber(passenger.berthNumber) || null,
        berthType: berthTypeName(passenger.berthCode),
        confirmed: passenger.isConfirmed ?? currentStatus.toUpperCase().startsWith('CNF'),
      };
    }),
    confirmationChance: null,
  };
}

/** `GET /v1/pnr/{pnr}/prediction` → probability 0..1, or `null`. */
export function mapPnrPrediction(data: RrPnrPredictionData): number | null {
  return clampChance(data.probability);
}

const BOARD_STATES: Record<string, BoardEntryState> = {
  'at-station': 'at_station',
  departed: 'departed',
  cancelled: 'cancelled',
  upcoming: 'upcoming',
  'not-started': 'upcoming',
  scheduled: 'upcoming',
};

/**
 * `GET /v1/stations/{code}/live?hours=` → station board entries.
 * The upstream board has no departures/arrivals switch; each entry keeps both
 * times and the service narrows it down.
 */
export function mapStationBoard(data: RrStationLiveData): StationBoardData {
  const entries: BoardEntry[] = [];
  for (const item of data.trains) {
    if (item.stop.isHalt === false) continue;
    if (!isValidDate(item.live.startDate)) continue;

    // UNVERIFIED against live API: `stop.day` is documented only as "day of the journey
    // (1 = start day)". It is taken as the day of the arrival (of the departure at the
    // train's origin); a departure whose clock time is earlier than the arrival's is
    // placed on the following day.
    const callDate = addDays(item.live.startDate, Math.max(1, wholeNumber(item.stop.day) ?? 1) - 1);
    const arrivalMinutes = parseClockTime(item.stop.arrival);
    const departureMinutes = parseClockTime(item.stop.departure);
    if (arrivalMinutes === null && departureMinutes === null) continue;

    const departsNextDay = arrivalMinutes !== null && departureMinutes !== null && departureMinutes < arrivalMinutes;
    const scheduledArrivalMs = arrivalMinutes === null ? null : offsetToMs(callDate, arrivalMinutes);
    const scheduledDepartureMs =
      departureMinutes === null ? null : offsetToMs(callDate, departureMinutes + (departsNextDay ? 1440 : 0));

    const state = BOARD_STATES[item.live.type] ?? 'upcoming';
    // "scheduled" means the upstream has no live data for the run: expected times stay unknown.
    const hasLiveData = item.live.type !== 'scheduled' && state !== 'cancelled';
    const delay = hasLiveData ? wholeNumber(item.live.delayMinutes) : null;
    const expected = (reported: string | null | undefined, scheduledMs: number | null): string | null => {
      if (!hasLiveData || scheduledMs === null) return null;
      return normaliseToIstIso(reported) ?? (delay === null ? null : toIstIso(scheduledMs + delay * MINUTE_MS));
    };

    entries.push({
      trainNumber: item.train.number.trim(),
      trainName: item.train.name.trim(),
      // The board carries bare codes for origin and destination; names come from the directory.
      origin: stationRef(item.train.source),
      destination: stationRef(item.train.destination),
      // May be a comma-separated list such as "3,4" when the timetable allows several platforms.
      platform: state === 'cancelled' ? null : platformText(item.stop.platform),
      state,
      scheduledArrival: scheduledArrivalMs === null ? null : toIstIso(scheduledArrivalMs),
      scheduledDeparture: scheduledDepartureMs === null ? null : toIstIso(scheduledDepartureMs),
      expectedArrival: expected(item.live.expectedArrivalTime, scheduledArrivalMs),
      expectedDeparture: expected(item.live.departedAt ?? item.live.expectedDepartureTime, scheduledDepartureMs),
      delayMinutes: delay,
    });
  }
  return { station: stationRef(data.station.code, data.station.name), entries };
}

/**
 * `GET /v1/trains/between/{from}/{to}?date=` → trains between two stations.
 * `date` is the departure date at the `from` station. The upstream list has no
 * availability, fares or delay figures, so `classes` is empty and the average
 * delay unknown: fetching them would cost one or more extra requests per train.
 */
export function mapTrainsBetween(data: RrTrainsBetweenData, date: string): TrainBetween[] {
  const trains: TrainBetween[] = [];
  for (const item of data.trains) {
    const departureMinutes = parseClockTime(item.from.departure);
    if (departureMinutes === null) continue;
    const departureMs = offsetToMs(date, departureMinutes);

    let durationMinutes = wholeNumber(item.duration);
    if (durationMinutes === null || durationMinutes <= 0) {
      // UNVERIFIED against live API: `to.day` appears in the documented example but not in
      // the schema. Without it, an arrival clock time before the departure's means next day.
      const arrivalMinutes = parseClockTime(item.to.arrival);
      if (arrivalMinutes === null) continue;
      const fromDay = wholeNumber(item.from.day);
      const toDay = wholeNumber(item.to.day);
      const dayGap = fromDay !== null && toDay !== null ? Math.max(0, toDay - fromDay) : arrivalMinutes < departureMinutes ? 1 : 0;
      durationMinutes = dayGap * 1440 + arrivalMinutes - departureMinutes;
      if (durationMinutes <= 0) continue;
    }

    trains.push({
      number: item.train.number.trim(),
      name: item.train.name.trim(),
      // `from.day` counts from 1 on the day the train leaves its origin.
      startDate: addDays(date, 1 - Math.max(1, wholeNumber(item.from.day) ?? 1)),
      departure: toIstIso(departureMs),
      arrival: toIstIso(departureMs + durationMinutes * MINUTE_MS),
      durationMinutes,
      averageDelayMinutes: null,
      classes: [],
    });
  }
  return trains.sort((a, b) => a.departure.localeCompare(b.departure));
}

/**
 * `GET /v1/trains/{number}/delay` → punctuality figures.
 * Throws `NotFoundError` when the upstream has no history for the train (it
 * then answers 200 with an empty `route` and no `summary`).
 */
export function mapPunctuality(data: RrDelayData): PunctualityStats {
  const average = wholeNumber(data.summary?.averageArrivalDelayMinutes ?? data.summary?.averageDepartureDelayMinutes);
  if (average === null) throw new NotFoundError('There is no punctuality history for that train yet.');
  const onTime = data.summary?.punctualityPercentage;

  // UNVERIFIED against live API: the headline figure uses `averageArrivalDelayMinutes`
  // and the per-station figure `arrivalDelayMinutes` (the docs also return the same
  // value as `delayArrival`). The upstream offers no per-run history, so `recentRuns`
  // is always empty with this provider.
  return {
    averageDelayMinutes: average,
    onTimePercent:
      onTime === null || onTime === undefined || !Number.isFinite(onTime) ? null : Math.min(100, Math.max(0, Math.round(onTime))),
    stations: (data.route ?? []).map((stop) => ({
      ...stationRef(stop.stationCode, stop.stationName),
      averageDelayMinutes: wholeNumber(stop.arrivalDelayMinutes ?? stop.delayArrival) ?? 0,
    })),
    recentRuns: [],
  };
}

const DISRUPTION_TITLES: Record<string, string> = {
  CANCELLED: 'Cancelled',
  PARTIALLY_CANCELLED: 'Partially cancelled',
  DIVERTED: 'Diverted',
  RESCHEDULED: 'Rescheduled',
};

/** `GET /v1/trains/exceptions` → one disruption per exception entry, tagged with its train. */
export function mapDisruptions(data: RrExceptionsData): TrainDisruption[] {
  const disruptions: TrainDisruption[] = [];
  for (const train of data.trains) {
    const trainNumber = train.trainNumber.trim();
    const fallbackDetail = train.startDate ? `Affects the run starting ${train.startDate}.` : '';

    // UNVERIFIED against live API: a train with several exceptions is documented as one
    // `MULTIPLE` entry whose parts are in `multipleExceptions`; only one level is unpacked.
    const leaves = (train.exceptions ?? []).flatMap((entry) =>
      entry.type === 'MULTIPLE' && entry.multipleExceptions?.length ? entry.multipleExceptions : [entry],
    );
    const entries = leaves.length > 0 ? leaves : [{ type: train.primaryType ?? 'UNKNOWN', message: train.message }];

    for (const entry of entries) {
      disruptions.push({
        trainNumber,
        title: DISRUPTION_TITLES[entry.type] ?? 'Service alert',
        detail: text(entry.message) ?? text(train.message) ?? fallbackDetail,
      });
    }
  }
  return disruptions;
}

/** `GET /v1/lookup/search/trains?q=` → number and name. */
export function mapTrainSearch(data: RrTrainSearchData): TrainSummary[] {
  return data
    .map((train) => ({ number: train.number.trim(), name: train.name.trim() }))
    .filter((train) => train.number !== '' && train.name !== '');
}

/** `GET /v1/lookup/search/stations?q=` → code and name. */
export function mapStationSearch(data: RrStationSearchData): StationRef[] {
  return data
    .filter((station) => station.code.trim() !== '')
    .map((station) => stationRef(station.code, station.name));
}
