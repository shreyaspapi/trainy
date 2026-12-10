import { describe, expect, it } from 'vitest';
import { PnrStatusSchema, StationRefSchema, TrainBetweenSchema } from '../../../src/domain/contract.js';
import { UpstreamUnavailableError } from '../../../src/domain/errors.js';
import {
  displayName,
  mapDisruptions,
  mapLiveStatus,
  mapPnrStatus,
  mapScheduleToSummary,
  mapStationBoard,
  mapStationSearch,
  mapTimetable,
  mapTrainSearch,
  mapTrainsBetween,
  parseIstWallClock,
  parseJourneyDate,
  previousRunMayBeRunning,
  resolveDayMonth,
} from '../../../src/providers/irctcdev/mappers.js';
import {
  CancelledBody,
  LiveBody,
  PnrBody,
  ScheduleBody,
  StationLiveBody,
  StationSearchBody,
  TrainNameSearchBody,
  TrainsBetweenBody,
} from '../../../src/providers/irctcdev/schemas.js';
import { irctcFixture } from '../../helpers.js';

const schedule = () => ScheduleBody.parse(irctcFixture('schedule-12951'));
const live = (name: string) => LiveBody.parse(irctcFixture(name)).data;

describe('irctc.dev schemas accept every saved response', () => {
  it.each([
    ['schedule-12951', ScheduleBody],
    ['live-12951-not-started', LiveBody],
    ['live-12627-not-started', LiveBody],
    ['live-12627-running', LiveBody],
    ['station-live-ndls', StationLiveBody],
    ['stations-search', StationSearchBody],
    ['trains-between-mmct-ndls', TrainsBetweenBody],
    ['search-name-number', TrainNameSearchBody],
    ['doc-search-name', TrainNameSearchBody],
    ['doc-pnr', PnrBody],
    ['doc-cancelled', CancelledBody],
  ] as const)('%s', (name, schema) => {
    expect(schema.safeParse(irctcFixture(name)).success).toBe(true);
  });

  it('tolerates missing optional fields and extra ones', () => {
    const body = irctcFixture('live-12951-not-started');
    delete body.data.currentDelayMin;
    delete body.data.stops[0].distanceKm;
    body.data.somethingNew = { nested: true };
    expect(LiveBody.safeParse(body).success).toBe(true);
  });
});

describe('mapTimetable (real schedule of 12951)', () => {
  it('maps stops, offsets across midnight, distance and duration', () => {
    const timetable = mapTimetable(schedule());
    expect(timetable).toMatchObject({
      number: '12951',
      name: 'NDLS TEJAS RAJ',
      from: { code: 'MMCT', name: 'Mumbai Central' },
      to: { code: 'NDLS', name: 'New Delhi' },
      distanceKm: 1380,
      durationMinutes: 932,
      formation: [],
    });
    expect(timetable.stops.map((stop) => stop.code)).toEqual(['MMCT', 'BVI', 'ST', 'BRC', 'RTM', 'NAD', 'KOTA', 'NDLS']);
    expect(timetable.stops[0]).toMatchObject({ arrivalOffsetMinutes: null, departureOffsetMinutes: 17 * 60, lat: 18.9695855, lon: 72.8193152 });
    // Ratlam is the next day: 00:25 → 1440 + 25.
    expect(timetable.stops[4]).toMatchObject({ code: 'RTM', arrivalOffsetMinutes: 1465, departureOffsetMinutes: 1468, distanceKm: 649 });
    expect(timetable.stops[7]).toMatchObject({ arrivalOffsetMinutes: 1440 + 512, departureOffsetMinutes: null });
    // irctc.dev has no platforms in the schedule.
    expect(timetable.stops.every((stop) => stop.platform === null)).toBe(true);
  });

  it('title-cases upper-case names of stations the directory does not know', () => {
    const body = schedule();
    body.data.stations[1]!.code = 'XYZQ';
    body.data.stations[1]!.name = 'KSR BENGALURU CITY JN';
    expect(mapTimetable(body).stops[1]!.name).toBe('Ksr Bengaluru City Jn');
  });

  it('never runs backwards when day offsets are missing', () => {
    const body = schedule();
    for (const station of body.data.stations) {
      station.dayOffset = null;
      station.arrivalDayOffset = null;
    }
    const offsets = mapTimetable(body).stops.flatMap((stop) => [stop.arrivalOffsetMinutes, stop.departureOffsetMinutes]);
    const known = offsets.filter((value): value is number => value !== null);
    expect(known).toEqual([...known].sort((a, b) => a - b));
    expect(known.at(-1)).toBe(1440 + 512);
  });

  it('rejects a schedule with fewer than two stops', () => {
    const body = schedule();
    body.data.stations = body.data.stations.slice(0, 1);
    expect(() => mapTimetable(body)).toThrow(UpstreamUnavailableError);
  });

  it('gives one search hit for a full train number', () => {
    expect(mapScheduleToSummary(schedule())).toEqual([{ number: '12951', name: 'NDLS TEJAS RAJ' }]);
  });
});

describe('mapLiveStatus', () => {
  it('reads a run under way (real 12627 of 2026-12-09)', () => {
    const snapshot = mapLiveStatus(live('live-12627-running'), '2026-12-09')!;
    expect(snapshot).toMatchObject({
      startDate: '2026-12-09',
      status: 'running',
      lat: null,
      lon: null,
      speedKmh: null,
      delayMinutes: 30,
      lastStationCode: null,
      nextStationCode: null,
      description: 'Departed from Vambori',
      updatedAt: '2026-12-10T12:28:00+05:30',
    });
    expect(snapshot.stops).toHaveLength(36);
    // Codes are not in the payload; names and distances are, for matching later.
    expect(snapshot.stops[0]).toMatchObject({ code: null, name: 'KSR Bengaluru', distanceKm: 0, state: 'departed' });
    // Times are actual once passed, on the stop's own calendar date.
    expect(snapshot.stops[8]).toMatchObject({
      name: 'Guntakal Jn',
      expectedArrival: '2026-12-10T00:41:00+05:30',
      expectedDeparture: '2026-12-10T00:55:00+05:30',
      delayMinutes: 25,
    });
    // The current place is a station where the train does not stop; "departed from" makes it departed.
    expect(snapshot.stops[19]).toMatchObject({ name: 'Vambori', state: 'departed' });
    expect(snapshot.stops[20]).toMatchObject({ name: 'Belapur', state: 'upcoming', expectedArrival: '2026-12-10T13:09:00+05:30' });
    expect(snapshot.stops[35]).toMatchObject({ name: 'New Delhi', expectedArrival: '2026-12-11T10:00:00+05:30', expectedDeparture: null });
    // The reported place, by name only, to place the train among the stations it runs through.
    expect(snapshot.location).toEqual({ code: null, name: 'Vambori', distanceKm: null });
  });

  it('reads a run that has not started (real 12951 of 2026-12-10)', () => {
    const snapshot = mapLiveStatus(live('live-12951-not-started'), '2026-12-10')!;
    expect(snapshot).toMatchObject({ startDate: '2026-12-10', status: 'not_started', description: null, delayMinutes: null, location: null });
    expect(snapshot.stops.every((stop) => stop.state === 'upcoming')).toBe(true);
    expect(snapshot.stops[7]).toMatchObject({ name: 'New Delhi', expectedArrival: '2026-12-11T08:32:00+05:30' });
  });

  it('marks a "current" stop the train is standing at as at_station', () => {
    const data = live('live-12627-running')!;
    data.locationStatus = 'arrived at';
    data.currentLocation = 'Ahilyanagar';
    data.stops = data.stops!.filter((stop) => stop.stationName !== 'Vambori');
    data.stops[18]!.status = 'current';
    const snapshot = mapLiveStatus(data, '2026-12-09')!;
    expect(snapshot.stops[18]).toMatchObject({ name: 'Ahilyanagar', state: 'at_station' });
    expect(snapshot.description).toBe('Arrived at Ahilyanagar');
    expect(snapshot.location).toEqual({ code: null, name: 'Ahilyanagar', distanceKm: 954 });
  });

  it('reads an arrived run and a cancelled one', () => {
    const arrived = live('live-12627-running')!;
    for (const stop of arrived.stops!) stop.status = 'passed';
    expect(mapLiveStatus(arrived, '2026-12-09')!.status).toBe('arrived');

    const cancelled = live('live-12627-running')!;
    cancelled.locationStatus = 'Cancelled';
    expect(mapLiveStatus(cancelled, '2026-12-09')!.status).toBe('cancelled');
  });

  it('is null without stops', () => {
    expect(mapLiveStatus({ stops: [] }, '2026-12-09')).toBeNull();
    expect(mapLiveStatus(null, '2026-12-09')).toBeNull();
  });

  it('knows when the previous day\'s run may still be on the way', () => {
    // Today's 12627 leaves at 19:20 and is due on day 3 at 09:00.
    const today = mapLiveStatus(live('live-12627-not-started'), '2026-12-10')!;
    expect(previousRunMayBeRunning(today, Date.parse('2026-12-10T12:28:00+05:30'))).toBe(true);
    // Yesterday's run is due on the 11th at 09:00; six hours of slack after that.
    expect(previousRunMayBeRunning(today, Date.parse('2026-12-11T14:59:00+05:30'))).toBe(true);
    expect(previousRunMayBeRunning(today, Date.parse('2026-12-11T15:01:00+05:30'))).toBe(false);
    // A run that is not "not started" is never second-guessed.
    expect(previousRunMayBeRunning(mapLiveStatus(live('live-12627-running'), '2026-12-09')!, Date.now())).toBe(false);
  });
});

describe('date helpers', () => {
  it('places a day-month without a year next to the reference date', () => {
    expect(resolveDayMonth('10-Dec', '2026-12-09')).toBe('2026-12-10');
    expect(resolveDayMonth('02-Jan', '2026-12-31')).toBe('2027-01-02');
    expect(resolveDayMonth('30-Dec', '2027-01-01')).toBe('2026-12-30');
    expect(resolveDayMonth('nonsense', '2026-12-09')).toBeNull();
  });

  it('parses the IST wall clock of lastUpdated', () => {
    expect(parseIstWallClock('10 Dec 2026 12:28')).toBe(Date.parse('2026-12-10T12:28:00+05:30'));
    expect(parseIstWallClock('yesterday')).toBeNull();
  });

  it('parses PNR journey dates in every form seen', () => {
    expect(parseJourneyDate('Nov 23, 2026 10:05:00 AM')).toBe('2026-11-23');
    expect(parseJourneyDate('2026-11-23')).toBe('2026-11-23');
    expect(parseJourneyDate('23-11-2026')).toBe('2026-11-23');
    expect(parseJourneyDate('Feb 30, 2026')).toBeNull();
  });

  it('title-cases only all-caps names', () => {
    expect(displayName('NEW DELHI')).toBe('New Delhi');
    expect(displayName('H Nizamuddin')).toBe('H Nizamuddin');
  });
});

describe('mapStationBoard (real NDLS board, read at 12:28 IST)', () => {
  const board = () => mapStationBoard(StationLiveBody.parse(irctcFixture('station-live-ndls')), 'NDLS', 0);
  const entry = (number: string) => board().entries.find((item) => item.trainNumber === number)!;

  it('names the station', () => {
    expect(board().station).toEqual({ code: 'NDLS', name: 'New Delhi' });
    expect(board().entries).toHaveLength(7);
  });

  it('reads a train that originates here (no arrival)', () => {
    expect(entry('12398')).toMatchObject({
      origin: { code: 'NDLS' },
      destination: { code: 'GAYA', name: 'Gaya Jn' },
      platform: '6',
      state: 'upcoming',
      scheduledArrival: null,
      scheduledDeparture: '2026-12-10T12:25:00+05:30',
      expectedDeparture: '2026-12-10T12:25:00+05:30',
      delayMinutes: 0,
    });
  });

  it('reads a terminating train that has arrived (actual time, no "*")', () => {
    expect(entry('12423')).toMatchObject({
      origin: { code: 'DBRG' },
      destination: { code: 'NDLS' },
      state: 'departed',
      scheduledArrival: '2026-12-10T10:30:00+05:30',
      expectedArrival: '2026-12-10T12:20:00+05:30',
      scheduledDeparture: null,
      delayMinutes: 110,
    });
  });

  it('keeps estimates ("*") as expected times of a train still to come', () => {
    expect(entry('12716')).toMatchObject({
      state: 'upcoming',
      scheduledArrival: '2026-12-10T12:45:00+05:30',
      expectedArrival: '2026-12-10T16:13:00+05:30',
      scheduledDeparture: '2026-12-10T13:00:00+05:30',
      expectedDeparture: '2026-12-10T16:18:00+05:30',
      delayMinutes: 198,
    });
  });

  it('places clock times on the right date around midnight', () => {
    const body = StationLiveBody.parse(irctcFixture('station-live-ndls'));
    body.queryTime = '2026-12-10T18:40:00.000Z'; // 00:10 IST on the 11th
    const train = body.trains.find((item) => item.trainNo === '12716')!;
    train.arrival = { scheduled: '23:50', actualOrEstimated: '00:05*', delayMinutes: 15, status: 'DELAYED' };
    train.departure = { scheduled: '23:58', actualOrEstimated: '00:15*', delayMinutes: 17, status: 'DELAYED' };
    const mapped = mapStationBoard(body, 'NDLS', 0).entries.find((item) => item.trainNumber === '12716')!;
    expect(mapped).toMatchObject({
      scheduledArrival: '2026-12-10T23:50:00+05:30',
      expectedArrival: '2026-12-11T00:05:00+05:30',
      scheduledDeparture: '2026-12-10T23:58:00+05:30',
      expectedDeparture: '2026-12-11T00:15:00+05:30',
    });
  });

  it('reads a cancellation and clears its live fields', () => {
    const body = StationLiveBody.parse(irctcFixture('station-live-ndls'));
    body.trains[0]!.arrival!.status = 'CANCELLED';
    const mapped = mapStationBoard(body, 'NDLS', 0).entries[0]!;
    expect(mapped).toMatchObject({ state: 'cancelled', platform: null, delayMinutes: null, expectedArrival: null });
  });
});

describe('mapTrainsBetween (real MMCT → NDLS)', () => {
  it('maps departure, arrival and duration on the requested date', () => {
    const trains = mapTrainsBetween(TrainsBetweenBody.parse(irctcFixture('trains-between-mmct-ndls')), '2026-12-11');
    expect(trains).toEqual([
      {
        number: '12951',
        name: 'NDLS TEJAS RAJ',
        startDate: '2026-12-11',
        departure: '2026-12-11T17:00:00+05:30',
        arrival: '2026-12-12T08:32:00+05:30',
        durationMinutes: 932,
        averageDelayMinutes: null,
        classes: [],
      },
    ]);
    for (const train of trains) TrainBetweenSchema.parse(train);
  });

  it('drops trains that do not run on that day, counting from their origin', () => {
    const body = TrainsBetweenBody.parse(irctcFixture('trains-between-mmct-ndls'));
    body.data[0]!.runningDays = ['Fri'];
    expect(mapTrainsBetween(body, '2026-12-11')).toHaveLength(1); // a Friday
    expect(mapTrainsBetween(body, '2026-12-12')).toHaveLength(0);
    // Passing `from` on day 2 of its run: the run started the day before.
    body.data[0]!.fromStationDayOffset = 1;
    const [train] = mapTrainsBetween(body, '2026-12-12');
    expect(train?.startDate).toBe('2026-12-11');
    expect(train?.departure).toBe('2026-12-12T17:00:00+05:30');
  });

  it('works out the duration from the clock times and day offsets when it is missing', () => {
    const body = TrainsBetweenBody.parse(irctcFixture('trains-between-mmct-ndls'));
    body.data[0]!.durationMin = null;
    expect(mapTrainsBetween(body, '2026-12-11')[0]!.durationMinutes).toBe(932);
  });

  it('lists classes when they are sent', () => {
    const body = TrainsBetweenBody.parse(irctcFixture('trains-between-mmct-ndls'));
    body.data[0]!.classes = ['3a', { code: '2A' }];
    expect(mapTrainsBetween(body, '2026-12-11')[0]!.classes).toEqual([
      { code: '3A', status: null, fare: null },
      { code: '2A', status: null, fare: null },
    ]);
  });
});

describe('mapPnrStatus (documented example)', () => {
  it('maps the documented confirmed booking', () => {
    const status = mapPnrStatus(PnrBody.parse(irctcFixture('doc-pnr')));
    expect(PnrStatusSchema.parse(status)).toEqual(status);
    expect(status).toMatchObject({
      trainNumber: '15726',
      date: '2026-11-23',
      from: { code: 'MFP' },
      to: { code: 'NJP' },
      boarding: { code: 'MFP' },
      classCode: 'SL',
      className: 'Sleeper',
      chartPrepared: false,
      fare: null,
      confirmationChance: null,
    });
    expect(status.passengers[0]).toEqual({
      index: 1,
      bookingStatus: 'CNF',
      currentStatus: 'CNF',
      coach: 'S4',
      berth: 65,
      berthType: 'Lower',
      confirmed: true,
    });
  });

  it('maps a waitlisted passenger and a prepared chart', () => {
    const body = PnrBody.parse(irctcFixture('doc-pnr'));
    body.data.chartStatus = 'CHART PREPARED';
    body.data.passengers[0] = { number: 1, bookingStatus: 'GNWL/45/GN', status: 'WL/12', coach: null, seat: null, berth: null, raw: 'WL/12' };
    const status = mapPnrStatus(body);
    expect(status.chartPrepared).toBe(true);
    expect(status.passengers[0]).toMatchObject({ bookingStatus: 'GNWL 45', currentStatus: 'WL 12', confirmed: false, coach: null, berth: null });
  });

  it('rejects a payload without a usable PNR or date', () => {
    const body = PnrBody.parse(irctcFixture('doc-pnr'));
    body.data.journeyDate = 'soon';
    expect(() => mapPnrStatus(body)).toThrow(UpstreamUnavailableError);
  });
});

describe('searches and disruptions', () => {
  it('maps the documented name search', () => {
    const trains = mapTrainSearch(TrainNameSearchBody.parse(irctcFixture('doc-search-name')));
    expect(trains[0]).toEqual({ number: '12213', name: 'YPR DEE DURONTO' });
  });

  it('maps the real station search', () => {
    const stations = mapStationSearch(StationSearchBody.parse(irctcFixture('stations-search')));
    expect(stations).toEqual([{ code: 'NDLS', name: 'New Delhi' }]);
    for (const station of stations) StationRefSchema.parse(station);
  });

  it('maps the documented cancellations', () => {
    const disruptions = mapDisruptions(CancelledBody.parse(irctcFixture('doc-cancelled')));
    expect(disruptions[0]).toEqual({
      trainNumber: '11002',
      title: 'Partially cancelled',
      detail: 'Cancelled between Dadar and Chhatrapati Shivaji Maharaj Terminus on the run starting 2026-10-23.',
    });
    const full = mapDisruptions({ trains: [{ trainNumber: '12345', isPartial: false, cancellationType: 'FULLY_CANCELLED', startDate: '23-10-2026' }] });
    expect(full).toEqual([{ trainNumber: '12345', title: 'Cancelled', detail: 'Cancelled on the run starting 2026-10-23.' }]);
  });
});
