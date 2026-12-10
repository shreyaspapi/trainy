import { describe, expect, it } from 'vitest';
import { toBoardRows } from '../../../src/domain/board.js';
import { NotFoundError } from '../../../src/domain/errors.js';
import { toIstIso } from '../../../src/domain/time.js';
import { SampleProvider } from '../../../src/providers/sample/SampleProvider.js';
import { MemoryCache } from '../../../src/services/cache.js';
import { RailService } from '../../../src/services/RailService.js';
import { DAY, HOUR, MINUTE, TestClock } from '../../helpers.js';

const NOW = '2026-12-09T22:10:00+05:30';

function setup(now = NOW, pnrPrediction = false) {
  const clock = new TestClock(now);
  const provider = new SampleProvider(clock);
  const service = new RailService({ provider, cache: new MemoryCache({ clock }), clock, pnrPrediction });
  return { clock, provider, service };
}

describe('SampleProvider', () => {
  it('needs no key and caps caching, because its data moves with the clock', () => {
    const { provider } = setup();
    expect(provider.name).toBe('sample');
    expect(provider.maxCacheTtlMs).toBe(30_000);
  });

  describe('12951 Mumbai Rajdhani, running now', () => {
    it('departed 5 h 10 min before the injected clock', async () => {
      const { service } = setup();
      const { data } = await service.getTrain('12951');
      expect(data).toMatchObject({
        number: '12951',
        name: 'Mumbai Rajdhani',
        date: '2026-12-09',
        from: { code: 'MMCT', name: 'Mumbai Central' },
        to: { code: 'NDLS', name: 'New Delhi' },
        distanceKm: 1386,
        durationMinutes: 932,
      });
      expect(data.stops[0]).toEqual({
        code: 'MMCT',
        name: 'Mumbai Central',
        lat: 18.97,
        lon: 72.82,
        distanceKm: 0,
        day: 1,
        scheduledArrival: null,
        scheduledDeparture: '2026-12-09T17:00:00+05:30',
        expectedArrival: null,
        expectedDeparture: '2026-12-09T17:00:00+05:30',
        delayMinutes: 0,
        platform: '5',
        status: 'departed',
        passing: [],
      });
      // Between Vadodara and Ratlam it runs through three stations; it is just past Godhra.
      expect(data.stops[3]!.passing.map((p) => [p.code, p.status])).toEqual([
        ['GDA', 'passed'],
        ['DHD', 'next'],
        ['MGN', 'upcoming'],
      ]);
      // 932 minutes after 17:00 is 08:32 the next morning.
      expect(data.stops.at(-1)).toMatchObject({
        code: 'NDLS',
        day: 2,
        scheduledArrival: '2026-12-10T08:32:00+05:30',
        scheduledDeparture: null,
        platform: '3',
      });
    });

    it('is near Godhra at 118 km/h, between Vadodara and Ratlam, on time', async () => {
      const { service, clock } = setup();
      const { data } = await service.getTrain('12951');
      expect(data.live).toEqual({
        status: 'running',
        lat: 22.78,
        lon: 73.61,
        speedKmh: 118,
        delayMinutes: 0,
        lastStationCode: 'BRC',
        nextStationCode: 'RTM',
        description: 'Near Godhra',
        updatedAt: toIstIso(clock.now()),
        estimated: false,
      });
      expect(data.stops.map((stop) => [stop.code, stop.status])).toEqual([
        ['MMCT', 'departed'],
        ['BVI', 'departed'],
        ['ST', 'departed'],
        ['BRC', 'departed'],
        ['RTM', 'next'],
        ['KOTA', 'upcoming'],
        ['NDLS', 'upcoming'],
      ]);
    });

    it('has the real route polyline and formation', async () => {
      const { service } = setup();
      const { data } = await service.getTrain('12951');
      expect(data.route).toHaveLength(13);
      expect(data.route[0]).toEqual([72.82, 18.97]);
      expect(data.route[4]).toEqual([73.61, 22.78]);
      expect(data.route.at(-1)).toEqual([77.22, 28.64]);
      expect(data.formation.join(' ')).toBe('ENG LPR A5 A4 A3 A2 A1 AE1 H1 PC B11 B10 B9 B8 B7 B6 B5 B4 B3 B2 B1 LPR VP');
    });

    it('moves with the clock: an hour later every time is an hour later', async () => {
      const { service, clock } = setup();
      clock.advance(HOUR);
      const { data } = await service.getTrain('12951');
      expect(data.stops[0]?.scheduledDeparture).toBe('2026-12-09T18:00:00+05:30');
      expect(data.live?.updatedAt).toBe('2026-12-09T23:10:00+05:30');
      expect(data.live?.nextStationCode).toBe('RTM');
    });

    it('keeps the start date of the run when the clock is just past midnight', async () => {
      const { service } = setup('2026-12-10T02:00:00+05:30');
      const { data } = await service.getTrain('12951');
      expect(data.date).toBe('2026-12-09');
      expect(data.stops[0]?.scheduledDeparture).toBe('2026-12-09T20:50:00+05:30');
      expect(data.stops.find((stop) => stop.code === 'ST')).toMatchObject({ day: 1, scheduledArrival: '2026-12-09T23:33:00+05:30' });
      expect(data.stops.find((stop) => stop.code === 'BRC')).toMatchObject({ day: 2, scheduledArrival: '2026-12-10T00:56:00+05:30' });
    });

    it('starts on whole minutes even when the clock does not', async () => {
      const { service } = setup('2026-12-09T22:10:47.300+05:30');
      const { data } = await service.getTrain('12951');
      expect(data.stops[0]?.scheduledDeparture).toBe('2026-12-09T17:00:00+05:30');
    });

    it('is a plain timetable day, without live data, for any other date', async () => {
      const { service } = setup();
      const { data } = await service.getTrain('12951', '2026-12-10');
      expect(data.date).toBe('2026-12-10');
      expect(data.live).toBeNull();
      expect(data.stops.map((stop) => stop.status)).toEqual(['next', ...Array(6).fill('upcoming')]);
    });
  });

  describe('future trains', () => {
    it('12302 Howrah Rajdhani departs in 1 day 18 h', async () => {
      const { service, clock } = setup();
      const { data } = await service.getTrain('12302', '2026-12-11');
      expect(data).toMatchObject({ name: 'Howrah Rajdhani', date: '2026-12-11', distanceKm: 1451, durationMinutes: 1025 });
      expect(data.stops[0]?.scheduledDeparture).toBe(toIstIso(clock.now() + DAY + 18 * HOUR));
      expect(data.stops.map((stop) => stop.code)).toEqual(['NDLS', 'CNB', 'PRYJ', 'DDU', 'GAYA', 'DHN', 'HWH']);
      expect(data.stops.map((stop) => stop.status)).toEqual(['next', ...Array(6).fill('upcoming')]);
      // No live reading is taken until 30 min before departure.
      expect(data.live).toBeNull();
      // No track geometry for this one: the stop coordinates stand in.
      expect(data.route).toHaveLength(7);
      expect(data.formation).toHaveLength(21);
    });

    it('12628 Karnataka Express departs in 9 days 22 h and takes three calendar days', async () => {
      const { service, clock } = setup();
      const { data } = await service.getTrain('12628', '2026-12-19');
      expect(data).toMatchObject({ name: 'Karnataka Express', date: '2026-12-19', to: { code: 'SBC', name: 'KSR Bengaluru' } });
      expect(data.stops[0]?.scheduledDeparture).toBe(toIstIso(clock.now() + 9 * DAY + 22 * HOUR));
      expect(data.stops.at(-1)).toMatchObject({ code: 'SBC', day: 3, platform: '8' });
      expect(data.live).toBeNull();
      expect(data.formation).toHaveLength(23);
    });
  });

  it('has exactly one "next" stop for every sample train at any time of day', async () => {
    for (const train of ['12951', '12302', '12628']) {
      for (let minutes = 0; minutes < 24 * 60; minutes += 37) {
        const { service } = setup(toIstIso(Date.parse('2026-12-09T00:00:00+05:30') + minutes * MINUTE));
        const { data } = await service.getTrain(train);
        expect(data.stops.filter((stop) => stop.status === 'next')).toHaveLength(1);
        // Statuses never go backwards along the route.
        const order = data.stops.map((stop) => ['departed', 'next', 'upcoming'].indexOf(stop.status));
        expect(order).toEqual([...order].sort((a, b) => a - b));
      }
    }
  });

  describe('PNRs', () => {
    it('8524631907: confirmed 3A berth on the running train', async () => {
      const { service } = setup();
      expect((await service.getPnr('8524631907')).data).toEqual({
        pnr: '8524631907',
        trainNumber: '12951',
        trainName: 'Mumbai Rajdhani',
        date: '2026-12-09',
        from: { code: 'MMCT', name: 'Mumbai Central' },
        to: { code: 'NDLS', name: 'New Delhi' },
        boarding: { code: 'MMCT', name: 'Mumbai Central' },
        classCode: '3A',
        className: 'AC 3 Tier',
        chartPrepared: true,
        fare: 3085,
        passengers: [
          { index: 1, bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'B4', berth: 23, berthType: 'Side Lower', confirmed: true },
        ],
        confirmationChance: null,
      });
    });

    it('6312084475: two confirmed 2A berths, chart not prepared', async () => {
      const { service } = setup();
      const { data } = await service.getPnr('6312084475');
      expect(data).toMatchObject({ trainNumber: '12302', date: '2026-12-11', classCode: '2A', className: 'AC 2 Tier', chartPrepared: false, fare: 4190, confirmationChance: null });
      expect(data.passengers.map((p) => [p.coach, p.berth, p.berthType, p.confirmed])).toEqual([
        ['A2', 15, 'Lower', true],
        ['A2', 16, 'Upper', true],
      ]);
    });

    it('2457719036: waitlisted, with a confirmation chance when PNR prediction is on', async () => {
      const { service } = setup(NOW, true);
      const { data } = await service.getPnr('2457719036');
      expect(data).toMatchObject({ trainNumber: '12628', date: '2026-12-19', classCode: '3A', fare: 2385, confirmationChance: 0.82 });
      expect(data.passengers).toEqual([
        { index: 1, bookingStatus: 'WL 14', currentStatus: 'WL 12', coach: null, berth: null, berthType: null, confirmed: false },
        { index: 2, bookingStatus: 'WL 15', currentStatus: 'WL 13', coach: null, berth: null, berthType: null, confirmed: false },
      ]);
    });
  });

  describe('station boards', () => {
    it.each(['NDLS', 'MMCT'])('%s has 5-6 departures with a mix of statuses and platforms', async (code) => {
      const { service, clock } = setup();
      const { data } = await service.getStationBoard(code, 'departures', 4);
      expect(data.station.code).toBe(code);
      expect(data.rows.length).toBeGreaterThanOrEqual(5);
      expect(data.rows.length).toBeLessThanOrEqual(6);

      const statuses = data.rows.map((row) => row.status);
      for (const status of ['on_time', 'late', 'boarding'] as const) expect(statuses).toContain(status);
      expect(statuses.filter((status) => status === 'cancelled')).toHaveLength(1);

      for (const row of data.rows) {
        expect(row.origin.code).toBe(code);
        if (row.status === 'cancelled') {
          expect(row).toMatchObject({ expectedTime: null, delayMinutes: null });
        } else {
          expect(row.platform).toMatch(/^\d+$/);
          expect(Date.parse(row.expectedTime!) - Date.parse(row.scheduledTime)).toBe(row.delayMinutes! * MINUTE);
        }
        // Every row is inside the requested window, measured from the injected clock.
        expect(Date.parse(row.scheduledTime)).toBeLessThanOrEqual(clock.now() + 4 * HOUR);
      }
      expect(data.rows.map((row) => row.scheduledTime)).toEqual(data.rows.map((row) => row.scheduledTime).sort());
    });

    it('narrows to the requested window and switches to arrivals', async () => {
      const { service } = setup();
      const twoHours = await service.getStationBoard('NDLS', 'departures', 2);
      expect(twoHours.data.rows.map((row) => row.trainNumber)).toEqual(['12952', '12302', '12628', '22436', '12622']);
      expect(twoHours.data.rows[0]).toMatchObject({ scheduledTime: '2026-12-09T22:16:00+05:30', status: 'boarding', platform: '3' });

      const arrivals = await service.getStationBoard('NDLS', 'arrivals', 8);
      expect(arrivals.data.rows).toHaveLength(6);
      expect(arrivals.data.rows.every((row) => row.destination.code === 'NDLS')).toBe(true);
      expect(arrivals.data.rows[0]).toMatchObject({ trainNumber: '12301', status: 'arrived', origin: { code: 'HWH', name: 'Howrah Jn' } });
    });

    it('produces entries the board logic accepts for both views', async () => {
      const { provider } = setup();
      const board = await provider.getStationBoard('mmct', 8);
      expect(board.station).toEqual({ code: 'MMCT', name: 'Mumbai Central' });
      expect(toBoardRows(board.entries, 'departures')).toHaveLength(6);
      expect(toBoardRows(board.entries, 'arrivals')).toHaveLength(5);
    });
  });

  describe('search', () => {
    it('finds trains by number prefix and by name, best matches first', async () => {
      const { provider } = setup();
      expect(await provider.searchTrains('1295')).toEqual([
        { number: '12951', name: 'Mumbai Rajdhani' },
        { number: '12952', name: 'Mumbai Rajdhani' },
        { number: '12953', name: 'August Kranti Rajdhani' },
        { number: '12954', name: 'August Kranti Rajdhani' },
      ]);
      const rajdhani = await provider.searchTrains('RAJDHANI');
      expect(rajdhani.length).toBeGreaterThanOrEqual(8);
      expect(rajdhani.length).toBeLessThanOrEqual(10);
      expect(await provider.searchTrains('karnataka')).toEqual([
        { number: '12627', name: 'Karnataka Express' },
        { number: '12628', name: 'Karnataka Express' },
      ]);
      expect(await provider.searchTrains('zzzz')).toEqual([]);
    });

    it('finds stations by code and by name', async () => {
      const { provider } = setup();
      expect((await provider.searchStations('ndls'))[0]).toEqual({ code: 'NDLS', name: 'New Delhi' });
      const delhi = await provider.searchStations('delhi');
      expect(delhi.map((station) => station.code)).toEqual(expect.arrayContaining(['NDLS', 'DLI']));
      // A code match outranks a match inside a name.
      expect((await provider.searchStations('st'))[0]).toEqual({ code: 'ST', name: 'Surat' });
      expect(await provider.searchStations('qqq')).toEqual([]);
    });
  });

  describe('trains between stations', () => {
    it.each([
      ['MMCT', 'NDLS', '12951'],
      ['NDLS', 'MMCT', '12952'],
      ['NDLS', 'HWH', '12302'],
      ['HWH', 'NDLS', '12301'],
    ])('%s to %s includes %s', async (from, to, number) => {
      const { service } = setup();
      const { data } = await service.getTrainsBetween(from, to, '2026-12-09');
      expect(data.length).toBeGreaterThanOrEqual(3);
      expect(data.map((train) => train.number)).toContain(number);
      expect(data.map((train) => train.departure)).toEqual(data.map((train) => train.departure).sort());
      for (const train of data) {
        expect(train.departure.startsWith('2026-12-09T')).toBe(true);
        expect(Date.parse(train.arrival) - Date.parse(train.departure)).toBe(train.durationMinutes * MINUTE);
        expect(train.classes.length).toBeGreaterThan(0);
      }
    });

    it('matches the contract example for 12952', async () => {
      const { service } = setup();
      const { data } = await service.getTrainsBetween('NDLS', 'MMCT', '2026-12-09');
      expect(data.find((train) => train.number === '12952')).toEqual({
        number: '12952',
        name: 'Mumbai Rajdhani',
        startDate: '2026-12-09',
        departure: '2026-12-09T16:55:00+05:30',
        arrival: '2026-12-10T08:35:00+05:30',
        durationMinutes: 940,
        averageDelayMinutes: 4,
        classes: [
          { code: '3A', status: 'AVL 42', fare: 3085 },
          { code: '2A', status: 'AVL 11', fare: 4250 },
          { code: '1A', status: 'AVL 3', fare: 5285 },
        ],
      });
    });

    it('returns an empty list for known stations without a sample connection', async () => {
      const { provider } = setup();
      expect(await provider.getTrainsBetween('NDLS', 'SBC', '2026-12-09')).toEqual([]);
    });
  });

  describe('punctuality', () => {
    it('12951 matches the contract example, with recent runs counted back from today', async () => {
      const { service } = setup();
      const { data } = await service.getPunctuality('12951');
      expect(data.averageDelayMinutes).toBe(12);
      expect(data.onTimePercent).toBe(71);
      expect(data.stations).toHaveLength(7);
      expect(data.stations).toContainEqual({ code: 'RTM', name: 'Ratlam Jn', averageDelayMinutes: 9 });
      expect(data.recentRuns[0]).toEqual({ date: '2026-12-08', delayMinutes: 31 });
      expect(data.recentRuns.map((run) => run.date)).toEqual([
        '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02',
      ]);
      expect(data.disruptions).toEqual([]);
    });

    it('covers all three trains, with a disruption on 12628', async () => {
      const { service } = setup();
      expect((await service.getPunctuality('12302')).data.averageDelayMinutes).toBe(18);
      const karnataka = (await service.getPunctuality('12628')).data;
      expect(karnataka.disruptions).toHaveLength(1);
      expect(karnataka.disruptions[0]?.title).toBe('Diverted');
    });
  });

  it('answers not found for anything else', async () => {
    const { provider } = setup();
    await expect(provider.getTimetable('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getRouteGeometry('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getLiveStatus('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getFormation('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getPunctuality('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getPnrStatus('1111111111')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getPnrPrediction('1111111111')).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getStationBoard('XYZ', 4)).rejects.toBeInstanceOf(NotFoundError);
    await expect(provider.getTrainsBetween('NDLS', 'XYZ', '2026-12-09')).rejects.toBeInstanceOf(NotFoundError);
  });
});
