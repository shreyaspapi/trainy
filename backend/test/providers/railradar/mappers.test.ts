/**
 * Every mapper is checked against the example response published in the
 * RailRadar docs (test/fixtures/railradar/*.json, saved verbatim), then against
 * hand-made variants with missing or odd fields.
 */
import { describe, expect, it } from 'vitest';
import { toBoardRows } from '../../../src/domain/board.js';
import { PnrStatusSchema, StationSearchSchema, TrainSearchSchema, TrainsBetweenSchema } from '../../../src/domain/contract.js';
import { NotFoundError, UpstreamUnavailableError } from '../../../src/domain/errors.js';
import {
  mapCoachPosition,
  mapDisruptions,
  mapFormation,
  mapLiveStatus,
  mapPnrPrediction,
  mapPnrStatus,
  mapPunctuality,
  mapRouteGeometry,
  mapStationBoard,
  mapStationSearch,
  mapTimetable,
  mapTrainSearch,
  mapTrainsBetween,
  splitFormation,
} from '../../../src/providers/railradar/mappers.js';
import {
  CoachCompositionData,
  DelayData,
  ExceptionsData,
  LiveData,
  PnrData,
  PnrPredictionData,
  RouteData,
  ScheduleData,
  StationCoachPositionData,
  StationLiveData,
  StationSearchData,
  TrainSearchData,
  TrainsBetweenData,
} from '../../../src/providers/railradar/schemas.js';
import { fixtureData } from '../../helpers.js';

const RAJDHANI_FORMATION = 'ENG LPR A5 A4 A3 A2 A1 AE1 H1 PC B11 B10 B9 B8 B7 B6 B5 B4 B3 B2 B1 LPR VP'.split(' ');

describe('mapTimetable (GET /v1/trains/{number})', () => {
  it('maps the documented example', () => {
    const timetable = mapTimetable(ScheduleData.parse(fixtureData('schedule')));
    expect(timetable).toMatchObject({
      number: '12919',
      name: 'Malwa SF Express',
      from: { code: 'DADN', name: 'Dr. Ambedkar Nagar' },
      to: { code: 'SVDK', name: 'Shri Mata Vaishno Devi Katra' },
      distanceKm: 1639.3,
      durationMinutes: 1720,
    });
    expect(timetable.stops).toEqual([
      {
        code: 'DADN',
        name: 'Dr. Ambedkar Nagar',
        lat: 22.55514,
        lon: 75.77084,
        distanceKm: 0,
        arrivalOffsetMinutes: null,
        departureOffsetMinutes: 11 * 60 + 50,
        platform: '3',
        // The two `isHalt: false` entries between the halts.
        passing: [
          { code: 'RAU', name: 'Rau', lat: 22.63562, lon: 75.81325, distanceKm: 9.6 },
          { code: 'RJNR', name: 'Rajendra Nagar', lat: 22.68436, lon: 75.83621, distanceKm: 14.8 },
        ],
      },
      {
        code: 'INDB',
        name: 'Indore Jn',
        lat: 22.717285,
        lon: 75.867913,
        distanceKm: 21.1,
        arrivalOffsetMinutes: 12 * 60 + 5,
        // The last stop of the example is treated as the terminus: no departure.
        departureOffsetMinutes: null,
        platform: '4',
      },
    ]);
    expect(timetable.formation).toHaveLength(23);
    expect(timetable.formation.slice(0, 4)).toEqual(['ENG', 'SLRD', 'GEN', 'GEN']);
    expect(timetable.formation.at(-1)).toBe('LPR');
  });

  const stop = (sequence: number, code: string, extra: Record<string, unknown>) => ({
    sequence,
    station: { code, name: `${code} station` },
    isHalt: true,
    ...extra,
  });
  const train = {
    number: ' 12951 ',
    name: 'Mumbai Rajdhani',
    source: { code: 'mmct', name: 'Mumbai Central' },
    destination: { code: 'NDLS' },
  };

  it('uses the documented journey day for overnight trains', () => {
    const timetable = mapTimetable(
      ScheduleData.parse({
        train,
        route: [
          stop(1, 'MMCT', { departure: '17:00', departureDay: 1 }),
          stop(2, 'KOTA', { arrival: '03:15', arrivalDay: 2, departure: '03:25', departureDay: 2 }),
          stop(3, 'NDLS', { arrival: '08:32', arrivalDay: 2 }),
        ],
      }),
    );
    expect(timetable.stops.map((s) => [s.arrivalOffsetMinutes, s.departureOffsetMinutes])).toEqual([
      [null, 1020],
      [1440 + 195, 1440 + 205],
      [1440 + 512, null],
    ]);
  });

  it('infers the day when it is missing: times never run backwards', () => {
    const timetable = mapTimetable(
      ScheduleData.parse({
        train,
        route: [
          stop(1, 'A', { departure: '23:30' }),
          stop(2, 'B', { arrival: '00:20', departure: '00:25' }),
          stop(3, 'C', { arrival: '23:50', departure: '23:55' }),
          stop(4, 'D', { arrival: '05:00' }),
        ],
      }),
    );
    expect(timetable.stops.map((s) => [s.arrivalOffsetMinutes, s.departureOffsetMinutes])).toEqual([
      [null, 1410],
      [1440 + 20, 1440 + 25],
      [1440 + 1430, 1440 + 1435],
      [2 * 1440 + 300, null],
    ]);
  });

  it('hangs stations without a stop off the halt before them, keeping only those it can place', () => {
    const timetable = mapTimetable(
      ScheduleData.parse({
        train,
        route: [
          stop(1, 'MMCT', { departure: '17:00', distance: 0 }),
          stop(2, 'DDR', { isHalt: false, distance: 9 }),
          stop(4, 'BVI', { arrival: '17:20', departure: '17:22', distance: 30 }),
          // Out of order in the payload; sorted by sequence.
          stop(6, 'VR', { isHalt: false, distance: 52, station: { code: 'vr', name: 'Virar', lat: 19.45, lng: 72.81 } }),
          stop(5, 'BSR', { isHalt: false, distance: 43 }),
          // No distance, or not between its two halts: cannot be placed or timed.
          stop(7, 'NODIST', { isHalt: false }),
          stop(8, 'FAR', { isHalt: false, distance: 400 }),
          stop(9, 'ST', { arrival: '19:43', distance: 263 }),
          stop(10, 'AFTER', { isHalt: false, distance: 270 }),
        ],
      }),
    );
    expect(timetable.stops.map((s) => s.code)).toEqual(['MMCT', 'BVI', 'ST']);
    expect(timetable.stops[0]!.passing).toEqual([{ code: 'DDR', name: 'DDR station', lat: null, lon: null, distanceKm: 9 }]);
    expect(timetable.stops[1]!.passing).toEqual([
      { code: 'BSR', name: 'BSR station', lat: null, lon: null, distanceKm: 43 },
      { code: 'VR', name: 'Virar', lat: 19.45, lon: 72.81, distanceKm: 52 },
    ]);
    // Past the last halt there is nothing to pass between.
    expect(timetable.stops[2]!.passing).toBeUndefined();
  });

  it('keeps only halts as stops, sorts by sequence and tolerates missing fields', () => {
    const timetable = mapTimetable(
      ScheduleData.parse({
        train,
        route: [
          stop(9, 'NDLS', { arrival: '08:32', arrivalDay: 2, platform: 3, distance: 1386 }),
          stop(5, 'XYZ', { isHalt: false, arrival: '20:00', departure: '20:00' }),
          { sequence: 1, station: { code: 'mmct', name: null, lat: null }, departure: '17:00', platform: ' ' },
        ],
      }),
    );
    expect(timetable.number).toBe('12951');
    expect(timetable.from).toEqual({ code: 'MMCT', name: 'Mumbai Central' });
    // No name in the payload: the built-in directory supplies one.
    expect(timetable.to).toEqual({ code: 'NDLS', name: 'New Delhi' });
    expect(timetable.stops.map((s) => s.code)).toEqual(['MMCT', 'NDLS']);
    expect(timetable.stops[0]).toMatchObject({ name: 'Mumbai Central', lat: null, lon: null, distanceKm: null, platform: null });
    expect(timetable.stops[1]).toMatchObject({ platform: '3', distanceKm: 1386 });
    // Train-level figures are absent: distance falls back to the last stop, duration is left to the assembler.
    expect(timetable.distanceKm).toBe(1386);
    expect(timetable.durationMinutes).toBeNull();
    expect(timetable.formation).toEqual([]);
  });

  it('refuses a schedule it cannot build a timetable from', () => {
    const oneHalt = { train, route: [stop(1, 'MMCT', { departure: '17:00' })] };
    expect(() => mapTimetable(ScheduleData.parse(oneHalt))).toThrow(UpstreamUnavailableError);

    const noTimes = { train, route: [stop(1, 'MMCT', {}), stop(2, 'NDLS', {})] };
    expect(() => mapTimetable(ScheduleData.parse(noTimes))).toThrow(UpstreamUnavailableError);
  });

  it('splits coach strings', () => {
    expect(splitFormation('ENG-LPR-A5')).toEqual(['ENG', 'LPR', 'A5']);
    expect(splitFormation(' ENG - LPR -- A5 ')).toEqual(['ENG', 'LPR', 'A5']);
    expect(splitFormation('')).toEqual([]);
    expect(splitFormation(null)).toEqual([]);
  });
});

describe('mapRouteGeometry (GET /v1/trains/{number}/route)', () => {
  it('maps the documented GeoJSON example, which is already [lon, lat]', () => {
    expect(mapRouteGeometry(RouteData.parse(fixtureData('route-geojson')))).toEqual([
      [75.77085, 22.55516],
      [75.7709, 22.56017],
      [75.77082, 22.56096],
    ]);
  });

  it('returns nothing for the encoded-polyline example, which is never requested', () => {
    expect(mapRouteGeometry(RouteData.parse(fixtureData('route-polyline')))).toEqual([]);
  });

  it('swaps the [lat, lng] pairs of format=coordinates', () => {
    const data = RouteData.parse({ format: 'coordinates', coordinates: [[18.97, 72.82], [28.64, 77.22]] });
    expect(mapRouteGeometry(data)).toEqual([
      [72.82, 18.97],
      [77.22, 28.64],
    ]);
  });

  it('drops broken points and extra dimensions', () => {
    const data = RouteData.parse({
      geojson: { geometry: { coordinates: [[72.82, 18.97, 14], [72.9], [500, 19], [77.22, 28.64]] } },
    });
    expect(mapRouteGeometry(data)).toEqual([
      [72.82, 18.97],
      [77.22, 28.64],
    ]);
    expect(mapRouteGeometry(RouteData.parse({ format: 'geojson', geojson: null }))).toEqual([]);
  });
});

describe('mapLiveStatus (GET /v1/trains/{number}/live)', () => {
  it('maps the documented example', () => {
    const live = mapLiveStatus(LiveData.parse(fixtureData('live')));
    expect(live).toEqual({
      startDate: '2026-11-02',
      status: 'running',
      // The example carries no coordinates and the reported station is not in its route excerpt.
      lat: null,
      lon: null,
      speedKmh: 0,
      delayMinutes: 4,
      lastStationCode: 'DWX',
      nextStationCode: 'MKC',
      description: 'At Ujjain Jn',
      updatedAt: '2026-11-02T14:01:51+05:30',
      // Only the one halting stop of the excerpt; the two pass-through stations are dropped.
      stops: [
        {
          code: 'DADN',
          state: 'departed',
          expectedArrival: null,
          expectedDeparture: '2026-11-02T11:57:54+05:30',
          delayMinutes: 8,
          platform: '1',
        },
      ],
      // Where the reading put the train, by distance along the route.
      location: { code: 'UJN', name: 'Ujjain Jn', distanceKm: 100.6 },
    });
  });

  it('reads the position from currentLocation.coordinates when present', () => {
    const data = fixtureData('live');
    data.currentLocation = {
      stationCode: 'GDA',
      stationName: 'Godhra Jn',
      status: 'departed',
      isHalt: false,
      coordinates: { lat: 22.78, lng: 73.61 },
      speedKmh: 118.4,
    };
    const live = mapLiveStatus(LiveData.parse(data));
    expect(live).toMatchObject({ lat: 22.78, lon: 73.61, speedKmh: 118.4, description: 'Near Godhra Jn' });
  });

  it('falls back to the coordinates of the reported station in the route', () => {
    const data = fixtureData('live');
    data.currentLocation = { stationCode: 'dadn', status: 'departed', isHalt: true };
    data.route[0].lat = 22.55514;
    data.route[0].lng = 75.77084;
    const live = mapLiveStatus(LiveData.parse(data));
    expect(live).toMatchObject({ lat: 22.55514, lon: 75.77084, description: 'Departed Dr. Ambedkar Nagar', speedKmh: null });
  });

  it('predicts times from scheduled plus delay when there is no actual time', () => {
    const data = fixtureData('live');
    data.route = [
      {
        sequence: 4,
        stationCode: 'INDB',
        isHalt: true,
        status: 'upcoming',
        scheduledArrival: '2026-11-02T12:05:00+05:30',
        scheduledDeparture: '2026-11-02T12:15:00+05:30',
        delayArrival: 9,
        platform: 4,
      },
      { sequence: 6, stationCode: 'DWX', status: 'diverted' },
      { sequence: 5, stationCode: 'UJN', status: 'something-new' },
    ];
    const live = mapLiveStatus(LiveData.parse(data));
    expect(live?.stops).toEqual([
      {
        code: 'INDB',
        state: 'upcoming',
        expectedArrival: '2026-11-02T12:14:00+05:30',
        expectedDeparture: '2026-11-02T12:15:00+05:30',
        delayMinutes: 9,
        platform: '4',
      },
      { code: 'UJN', state: null, expectedArrival: null, expectedDeparture: null, delayMinutes: null, platform: null },
      { code: 'DWX', state: 'skipped', expectedArrival: null, expectedDeparture: null, delayMinutes: null, platform: null },
    ]);
  });

  it.each([
    ['not-started', 'not_started'],
    ['completed', 'arrived'],
    ['cancelled', 'cancelled'],
  ])('maps status %s to %s and tolerates a bare payload', (upstream, expected) => {
    const live = mapLiveStatus(LiveData.parse({ trainNumber: '12951', startDate: '2026-12-09', status: upstream }));
    expect(live).toEqual({
      startDate: '2026-12-09',
      status: expected,
      lat: null,
      lon: null,
      speedKmh: null,
      delayMinutes: null,
      lastStationCode: null,
      nextStationCode: null,
      description: null,
      updatedAt: null,
      stops: [],
      location: null,
    });
  });

  it('returns null for a run it cannot interpret', () => {
    expect(mapLiveStatus(LiveData.parse({ trainNumber: '1', startDate: '2026-12-09', status: 'teleporting' }))).toBeNull();
    expect(mapLiveStatus(LiveData.parse({ trainNumber: '1', startDate: '09/12/2026', status: 'running' }))).toBeNull();
  });
});

describe('mapFormation (GET /v1/trains/{number}/coaches)', () => {
  it('maps the documented example', () => {
    expect(mapFormation(CoachCompositionData.parse(fixtureData('coaches')))).toEqual(RAJDHANI_FORMATION);
  });

  it('falls back to the rake, ordered by position', () => {
    const data = CoachCompositionData.parse({
      coachPosition: null,
      rake: [
        { position: 3, code: 'A1' },
        { position: 1, code: 'ENG' },
        { position: 2, code: ' H1 ' },
      ],
    });
    expect(mapFormation(data)).toEqual(['ENG', 'H1', 'A1']);
    expect(mapFormation(CoachCompositionData.parse({}))).toEqual([]);
  });
});

describe('mapCoachPosition (GET /v1/trains/{number}/coaches/{station})', () => {
  it('maps the documented example', () => {
    expect(mapCoachPosition(StationCoachPositionData.parse(fixtureData('coach-position')))).toEqual({
      station: { code: 'BRC', name: 'Vadodara Jn' },
      platform: '1',
      formation: RAJDHANI_FORMATION,
    });
  });

  it('reports no platform for a pass-through station', () => {
    const data = StationCoachPositionData.parse({ station: { code: 'gda', platform: null }, rake: [{ position: 1, code: 'ENG' }] });
    expect(mapCoachPosition(data)).toEqual({ station: { code: 'GDA', name: 'Godhra Jn' }, platform: null, formation: ['ENG'] });
  });
});

describe('mapPnrStatus (GET /v1/pnr/{pnr})', () => {
  it('maps the documented example into a valid contract payload', () => {
    const status = mapPnrStatus(PnrData.parse(fixtureData('pnr')));
    expect(status).toEqual({
      pnr: '1234567890',
      trainNumber: '12951',
      trainName: 'Mumbai Central - New Delhi Rajdhani Express',
      date: '2026-12-10',
      from: { code: 'MMCT', name: 'Mumbai Central' },
      to: { code: 'NDLS', name: 'New Delhi' },
      boarding: { code: 'MMCT', name: 'Mumbai Central' },
      classCode: '3A',
      className: 'AC 3 Tier',
      chartPrepared: false,
      fare: 1447,
      passengers: [
        {
          index: 1,
          bookingStatus: 'WL 14',
          currentStatus: 'CNF',
          coach: 'B4',
          berth: 58,
          berthType: 'Lower',
          confirmed: true,
        },
      ],
      confirmationChance: null,
    });
    expect(PnrStatusSchema.parse(status)).toEqual(status);
  });

  it('handles waitlisted passengers and missing optional fields', () => {
    const data = fixtureData('pnr');
    delete data.train.boardingPoint;
    delete data.train.reservationUpto;
    delete data.journey.bookingFare;
    data.journey.class = 'sl';
    data.passengers = [
      { passengerNumber: 1, bookingStatus: 'WL/14/GN', currentStatus: 'WL/12', coach: '', berthNumber: 0, berthCode: null },
      { passengerNumber: 0, bookingStatus: 'RAC/3', currentStatus: 'CNF/S4/41', coach: 'S4', berthNumber: 41, berthCode: 'SU' },
    ];
    const status = mapPnrStatus(PnrData.parse(data));
    expect(status).toMatchObject({
      to: { code: 'NDLS', name: 'New Delhi' },
      boarding: { code: 'MMCT', name: 'Mumbai Central' },
      classCode: 'SL',
      className: 'Sleeper',
      fare: null,
    });
    expect(status.passengers).toEqual([
      { index: 1, bookingStatus: 'WL 14', currentStatus: 'WL 12', coach: null, berth: null, berthType: null, confirmed: false },
      { index: 2, bookingStatus: 'RAC 3', currentStatus: 'CNF', coach: 'S4', berth: 41, berthType: 'Side Upper', confirmed: true },
    ]);
    expect(PnrStatusSchema.parse(status)).toEqual(status);
  });

  it('prefers reservationUpto for the destination and boardingPoint for boarding', () => {
    const data = fixtureData('pnr');
    data.train.boardingPoint = { code: 'BVI', name: 'Borivali' };
    data.train.reservationUpto = { code: 'KOTA', name: 'Kota Jn' };
    const status = mapPnrStatus(PnrData.parse(data));
    expect(status.from.code).toBe('MMCT');
    expect(status.boarding).toEqual({ code: 'BVI', name: 'Borivali' });
    expect(status.to).toEqual({ code: 'KOTA', name: 'Kota Jn' });
  });

  it('refuses a payload without a usable PNR or date', () => {
    const badPnr = fixtureData('pnr');
    badPnr.pnrNumber = '12345';
    expect(() => mapPnrStatus(PnrData.parse(badPnr))).toThrow(UpstreamUnavailableError);

    const badDate = fixtureData('pnr');
    badDate.journey.date = '10-12-2026';
    expect(() => mapPnrStatus(PnrData.parse(badDate))).toThrow(UpstreamUnavailableError);
  });
});

describe('mapPnrPrediction (GET /v1/pnr/{pnr}/prediction)', () => {
  it('maps the documented example', () => {
    expect(mapPnrPrediction(PnrPredictionData.parse(fixtureData('pnr-prediction')))).toBe(0.85);
  });

  it('clamps odd values and tolerates a missing probability', () => {
    expect(mapPnrPrediction(PnrPredictionData.parse({ probability: 1.7 }))).toBe(1);
    expect(mapPnrPrediction(PnrPredictionData.parse({ probability: null }))).toBeNull();
    expect(mapPnrPrediction(PnrPredictionData.parse({}))).toBeNull();
  });
});

describe('mapStationBoard (GET /v1/stations/{code}/live)', () => {
  it('maps the documented example', () => {
    const board = mapStationBoard(StationLiveData.parse(fixtureData('station-live')));
    expect(board.station).toEqual({ code: 'INDB', name: 'Indore Jn' });
    expect(board.entries).toEqual([
      {
        trainNumber: '12920',
        trainName: 'Malwa SF Express',
        // The board has codes only; neither is in the built-in directory.
        origin: { code: 'SVDK', name: 'Shri Mata Vaishno Devi Katra' },
        destination: { code: 'DADN', name: 'Dr. Ambedkar Nagar' },
        platform: '4',
        state: 'at_station',
        // Run started 1 November, this is day 2 of it.
        scheduledArrival: '2026-11-02T13:35:00+05:30',
        scheduledDeparture: '2026-11-02T13:45:00+05:30',
        expectedArrival: '2026-11-02T13:35:00+05:30',
        expectedDeparture: '2026-11-02T13:45:00+05:30',
        delayMinutes: 0,
      },
      {
        trainNumber: '19313',
        trainName: 'Indore - Patna Express',
        origin: { code: 'INDB', name: 'Indore Jn' },
        destination: { code: 'PNBE', name: 'Patna Jn' },
        platform: '3',
        state: 'upcoming',
        scheduledArrival: null,
        scheduledDeparture: '2026-11-02T13:55:00+05:30',
        expectedArrival: null,
        expectedDeparture: '2026-11-02T13:55:00+05:30',
        delayMinutes: 0,
      },
      {
        trainNumber: '11703',
        trainName: 'Dr. Ambedkar Nagar Express',
        origin: { code: 'REWA', name: 'Rewa' },
        destination: { code: 'DADN', name: 'Dr. Ambedkar Nagar' },
        platform: '1',
        state: 'upcoming',
        scheduledArrival: '2026-11-02T14:15:00+05:30',
        scheduledDeparture: '2026-11-02T14:25:00+05:30',
        expectedArrival: '2026-11-02T14:15:00+05:30',
        expectedDeparture: '2026-11-02T14:25:00+05:30',
        delayMinutes: 0,
      },
    ]);
  });

  it('becomes the contract rows for departures and arrivals', () => {
    const board = mapStationBoard(StationLiveData.parse(fixtureData('station-live')));
    expect(toBoardRows(board.entries, 'departures').map((row) => [row.trainNumber, row.status])).toEqual([
      ['12920', 'boarding'],
      ['19313', 'on_time'],
      ['11703', 'on_time'],
    ]);
    expect(toBoardRows(board.entries, 'arrivals').map((row) => [row.trainNumber, row.status])).toEqual([
      ['12920', 'arrived'],
      ['11703', 'on_time'],
    ]);
  });

  const item = (stop: Record<string, unknown>, live: Record<string, unknown>) => ({
    train: { number: '12951', name: 'Mumbai Rajdhani', source: 'mmct', destination: 'NDLS' },
    stop: { isHalt: true, day: 1, platform: '5', ...stop },
    live: { startDate: '2026-12-09', ...live },
  });
  const boardOf = (...trains: unknown[]) =>
    mapStationBoard(StationLiveData.parse({ station: { code: 'kota' }, trains })).entries;

  it('names well-known stations and falls back to the code for the board station', () => {
    const board = mapStationBoard(StationLiveData.parse({ station: { code: 'kota' }, trains: [] }));
    expect(board).toEqual({ station: { code: 'KOTA', name: 'Kota Jn' }, entries: [] });
  });

  it('blanks platform, expected times and delay for cancelled trains', () => {
    const [entry] = boardOf(item({ arrival: '03:15', departure: '03:25', day: 2 }, { type: 'cancelled' }));
    expect(entry).toMatchObject({
      state: 'cancelled',
      origin: { code: 'MMCT', name: 'Mumbai Central' },
      platform: null,
      scheduledArrival: '2026-12-10T03:15:00+05:30',
      expectedArrival: null,
      expectedDeparture: null,
      delayMinutes: null,
    });
  });

  it('leaves expected times unknown when the upstream has no live data ("scheduled")', () => {
    const [entry] = boardOf(item({ arrival: '03:15', departure: '03:25', day: 2 }, { type: 'scheduled', delayMinutes: 7 }));
    expect(entry).toMatchObject({ state: 'upcoming', expectedArrival: null, expectedDeparture: null, delayMinutes: null });
  });

  it('derives expected times from the delay and uses departedAt for departed trains', () => {
    const [late, gone] = boardOf(
      item({ arrival: '03:15', departure: '03:25', day: 2 }, { type: 'upcoming', delayMinutes: 20 }),
      item(
        { arrival: '03:15', departure: '03:25', day: 2 },
        { type: 'departed', delayMinutes: 4, departedAt: '2026-12-09T21:59:00Z', expectedArrivalTime: '2026-12-10T03:18:00+05:30' },
      ),
    );
    expect(late).toMatchObject({
      expectedArrival: '2026-12-10T03:35:00+05:30',
      expectedDeparture: '2026-12-10T03:45:00+05:30',
      delayMinutes: 20,
    });
    expect(gone).toMatchObject({
      state: 'departed',
      expectedArrival: '2026-12-10T03:18:00+05:30',
      expectedDeparture: '2026-12-10T03:29:00+05:30',
      delayMinutes: 4,
    });
  });

  it('puts a departure after midnight on the day after the arrival', () => {
    const [entry] = boardOf(item({ arrival: '23:55', departure: '00:05', day: 1, platform: 2 }, { type: 'upcoming' }));
    expect(entry).toMatchObject({
      platform: '2',
      scheduledArrival: '2026-12-09T23:55:00+05:30',
      scheduledDeparture: '2026-12-10T00:05:00+05:30',
    });
  });

  it('skips pass-through trains and rows without times or a usable start date', () => {
    const entries = boardOf(
      item({ arrival: '03:15', departure: '03:15', isHalt: false }, { type: 'upcoming' }),
      item({ arrival: null, departure: null }, { type: 'upcoming' }),
      item({ arrival: '03:15' }, { type: 'upcoming', startDate: 'yesterday' }),
    );
    expect(entries).toEqual([]);
  });
});

describe('mapTrainsBetween (GET /v1/trains/between/{from}/{to})', () => {
  it('maps the documented example into valid contract rows', () => {
    const trains = mapTrainsBetween(TrainsBetweenData.parse(fixtureData('trains-between')), '2026-11-03');
    expect(trains).toEqual([
      {
        number: '19304',
        name: 'Bhopal - Indore Express',
        // Reaches Bhopal on day 2 of a run that started the day before.
        startDate: '2026-11-02',
        departure: '2026-11-03T03:05:00+05:30',
        arrival: '2026-11-03T04:45:00+05:30',
        durationMinutes: 100,
        averageDelayMinutes: null,
        classes: [],
      },
    ]);
    expect(TrainsBetweenSchema.parse(trains)).toEqual(trains);
  });

  const row = (number: string, from: Record<string, unknown>, to: Record<string, unknown>, duration?: number | null) => ({
    train: { number, name: `Train ${number}` },
    from,
    to,
    duration,
  });

  it('works out overnight arrivals with and without a duration', () => {
    const data = TrainsBetweenData.parse({
      trains: [
        row('22209', { departure: '23:10', day: 1 }, { arrival: '15:55', day: 2 }, 1005),
        row('12951', { departure: '17:00', day: 1 }, { arrival: '08:32', day: 2 }, null),
        row('12903', { departure: '18:45' }, { arrival: '16:35' }),
        row('12628', { departure: '20:20', day: 1 }, { arrival: '13:40', day: 3 }),
      ],
    });
    expect(mapTrainsBetween(data, '2026-12-09').map((t) => [t.number, t.departure, t.arrival, t.durationMinutes])).toEqual([
      ['12951', '2026-12-09T17:00:00+05:30', '2026-12-10T08:32:00+05:30', 932],
      ['12903', '2026-12-09T18:45:00+05:30', '2026-12-10T16:35:00+05:30', 1310],
      ['12628', '2026-12-09T20:20:00+05:30', '2026-12-11T13:40:00+05:30', 2480],
      ['22209', '2026-12-09T23:10:00+05:30', '2026-12-10T15:55:00+05:30', 1005],
    ]);
  });

  it('skips rows without a departure or without any way to tell the arrival', () => {
    const data = TrainsBetweenData.parse({
      trains: [row('1', { departure: null }, { arrival: '08:00' }, 60), row('2', { departure: '09:00' }, {}, null)],
    });
    expect(mapTrainsBetween(data, '2026-12-09')).toEqual([]);
  });
});

describe('mapPunctuality (GET /v1/trains/{number}/delay)', () => {
  it('maps the documented example', () => {
    expect(mapPunctuality(DelayData.parse(fixtureData('delay')))).toEqual({
      averageDelayMinutes: 24,
      onTimePercent: 9,
      stations: [
        { code: 'NDLS', name: 'New Delhi', averageDelayMinutes: 0 },
        { code: 'MTJ', name: 'Mathura Jn', averageDelayMinutes: 17 },
      ],
      recentRuns: [],
    });
  });

  it('treats "no history" (empty route, no summary) as not found', () => {
    const data = DelayData.parse({ trainNumber: '99999', message: 'Insufficient historical delay data available for this train.', route: [] });
    expect(() => mapPunctuality(data)).toThrow(NotFoundError);
  });

  it('tolerates missing percentages, names and per-station figures', () => {
    const data = DelayData.parse({
      trainNumber: '12951',
      summary: { averageDepartureDelayMinutes: 6.4, punctualityPercentage: null },
      route: [{ stationCode: 'rtm', delayArrival: 9 }, { stationCode: 'QQQ' }],
    });
    expect(mapPunctuality(data)).toEqual({
      averageDelayMinutes: 6,
      onTimePercent: null,
      stations: [
        { code: 'RTM', name: 'Ratlam Jn', averageDelayMinutes: 9 },
        { code: 'QQQ', name: 'QQQ', averageDelayMinutes: 0 },
      ],
      recentRuns: [],
    });
  });
});

describe('mapDisruptions (GET /v1/trains/exceptions)', () => {
  it('maps the documented example', () => {
    expect(mapDisruptions(ExceptionsData.parse(fixtureData('exceptions')))).toEqual([
      { trainNumber: '06106', title: 'Cancelled', detail: 'This train service has been cancelled/discontinued.' },
    ]);
  });

  it('unpacks MULTIPLE entries and falls back when messages are missing', () => {
    const data = ExceptionsData.parse({
      trains: [
        {
          trainNumber: '12628',
          startDate: '2026-12-09',
          primaryType: 'MULTIPLE',
          exceptions: [
            {
              type: 'MULTIPLE',
              message: 'Several changes',
              multipleExceptions: [
                { type: 'RESCHEDULED', message: 'Departs 135 minutes late.' },
                { type: 'DIVERTED', message: null },
              ],
            },
          ],
        },
        { trainNumber: '12302', primaryType: 'PARTIALLY_CANCELLED', message: 'Short terminated at Dhanbad Jn.' },
        { trainNumber: '12951', startDate: '2026-12-09', exceptions: [{ type: 'SOMETHING_NEW' }] },
      ],
    });
    expect(mapDisruptions(data)).toEqual([
      { trainNumber: '12628', title: 'Rescheduled', detail: 'Departs 135 minutes late.' },
      { trainNumber: '12628', title: 'Diverted', detail: 'Affects the run starting 2026-12-09.' },
      { trainNumber: '12302', title: 'Partially cancelled', detail: 'Short terminated at Dhanbad Jn.' },
      { trainNumber: '12951', title: 'Service alert', detail: 'Affects the run starting 2026-12-09.' },
    ]);
  });
});

describe('search mappers (GET /v1/lookup/search/*)', () => {
  it('maps the documented train search example', () => {
    const trains = mapTrainSearch(TrainSearchData.parse(fixtureData('search-trains')));
    expect(trains).toEqual([{ number: '12952', name: 'New Delhi - Mumbai Central Tejas Rajdhani Express' }]);
    expect(TrainSearchSchema.parse(trains)).toEqual(trains);
  });

  it('maps the documented station search example', () => {
    const stations = mapStationSearch(StationSearchData.parse(fixtureData('search-stations')));
    expect(stations).toEqual([{ code: 'NDLS', name: 'New Delhi' }]);
    expect(StationSearchSchema.parse(stations)).toEqual(stations);
  });

  it('cleans up odd entries', () => {
    expect(mapTrainSearch(TrainSearchData.parse([{ number: ' 12951 ', name: ' Mumbai Rajdhani ' }, { number: '', name: 'x' }]))).toEqual([
      { number: '12951', name: 'Mumbai Rajdhani' },
    ]);
    expect(mapStationSearch(StationSearchData.parse([{ code: 'ndls', name: '' }, { code: ' ', name: 'Nowhere' }]))).toEqual([
      { code: 'NDLS', name: 'New Delhi' },
    ]);
  });
});
