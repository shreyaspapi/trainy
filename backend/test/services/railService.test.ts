import { describe, expect, it, vi } from 'vitest';
import type { PnrStatus } from '../../src/domain/contract.js';
import { NotFoundError, RateLimitedError, UpstreamUnavailableError } from '../../src/domain/errors.js';
import type { LiveSnapshot, StationBoardData, Timetable } from '../../src/domain/model.js';
import type { RailProvider } from '../../src/providers/RailProvider.js';
import { MemoryCache } from '../../src/services/cache.js';
import { FINISHED_RUN_TTL_MS, PNR_OPEN_TTL_MS } from '../../src/domain/refresh.js';
import { RailService, TTL, type RailServiceOptions } from '../../src/services/RailService.js';
import { DAY, HOUR, MINUTE, SECOND, TestClock } from '../helpers.js';

const timetable: Timetable = {
  number: '12951',
  name: 'Mumbai Rajdhani',
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'NDLS', name: 'New Delhi' },
  distanceKm: 1386,
  durationMinutes: 932,
  stops: [
    { code: 'MMCT', name: 'Mumbai Central', lat: 18.97, lon: 72.82, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 1020, platform: '5' },
    { code: 'KOTA', name: 'Kota Jn', lat: 25.18, lon: 75.85, distanceKm: 919, arrivalOffsetMinutes: 1635, departureOffsetMinutes: 1645, platform: '1' },
    { code: 'NDLS', name: 'New Delhi', lat: 28.64, lon: 77.22, distanceKm: 1386, arrivalOffsetMinutes: 1952, departureOffsetMinutes: null, platform: '3' },
  ],
  formation: ['ENG', 'A1', 'B1'],
};

const liveSnapshot: LiveSnapshot = {
  startDate: '2026-12-09',
  status: 'running',
  lat: 22.78,
  lon: 73.61,
  speedKmh: 118,
  delayMinutes: 0,
  lastStationCode: 'MMCT',
  nextStationCode: 'KOTA',
  description: 'Near Godhra',
  updatedAt: '2026-12-09T22:09:00+05:30',
  stops: [],
};

const pnr = (confirmed: boolean): PnrStatus => ({
  pnr: '8524631907',
  trainNumber: '12951',
  trainName: 'Mumbai Rajdhani',
  date: '2026-12-09',
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'NDLS', name: 'New Delhi' },
  boarding: { code: 'MMCT', name: 'Mumbai Central' },
  classCode: '3A',
  className: 'AC 3 Tier',
  chartPrepared: false,
  fare: 3085,
  passengers: [
    { index: 1, bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'B4', berth: 23, berthType: 'Side Lower', confirmed: true },
    { index: 2, bookingStatus: 'WL 3', currentStatus: confirmed ? 'CNF' : 'WL 1', coach: null, berth: null, berthType: null, confirmed },
  ],
  confirmationChance: null,
});

const board: StationBoardData = {
  station: { code: 'NDLS', name: 'New Delhi' },
  entries: [
    {
      trainNumber: '12302',
      trainName: 'Howrah Rajdhani',
      origin: { code: 'NDLS', name: 'New Delhi' },
      destination: { code: 'HWH', name: 'Howrah Jn' },
      platform: '9',
      state: 'upcoming',
      scheduledArrival: null,
      scheduledDeparture: '2026-12-09T22:30:00+05:30',
      expectedArrival: null,
      expectedDeparture: '2026-12-09T22:40:00+05:30',
      delayMinutes: 10,
    },
    {
      trainNumber: '12951',
      trainName: 'Mumbai Rajdhani',
      origin: { code: 'MMCT', name: 'Mumbai Central' },
      destination: { code: 'NDLS', name: 'New Delhi' },
      platform: '3',
      state: 'at_station',
      scheduledArrival: '2026-12-09T22:05:00+05:30',
      scheduledDeparture: null,
      expectedArrival: '2026-12-09T22:05:00+05:30',
      expectedDeparture: null,
      delayMinutes: 0,
    },
  ],
};

function fakeProvider(overrides: Partial<RailProvider> = {}) {
  const provider = {
    name: 'railradar' as const,
    searchTrains: vi.fn(async () => [{ number: '12951', name: 'Mumbai Rajdhani' }]),
    searchStations: vi.fn(async () => [{ code: 'NDLS', name: 'New Delhi' }]),
    getTimetable: vi.fn(async () => timetable),
    getRouteGeometry: vi.fn(async (): Promise<[number, number][]> => [
      [72.82, 18.97],
      [73.61, 22.78],
      [77.22, 28.64],
    ]),
    getLiveStatus: vi.fn(async (): Promise<LiveSnapshot | null> => liveSnapshot),
    getFormation: vi.fn(async () => ['ENG', 'H1']),
    getPnrStatus: vi.fn(async () => pnr(true)),
    getPnrPrediction: vi.fn(async (): Promise<number | null> => 0.82),
    getStationBoard: vi.fn(async () => board),
    getTrainsBetween: vi.fn(async () => []),
    getPunctuality: vi.fn(async () => ({
      averageDelayMinutes: 12,
      onTimePercent: 71,
      stations: [{ code: 'KOTA', name: 'Kota Jn', averageDelayMinutes: 11 }],
      recentRuns: [{ date: '2026-12-08', delayMinutes: 31 }],
    })),
    getDisruptions: vi.fn(async () => [
      { trainNumber: '12951', title: 'Diverted', detail: 'Via Nagda.' },
      { trainNumber: '12302', title: 'Cancelled', detail: 'Fog.' },
    ]),
    ...overrides,
  };
  return provider satisfies RailProvider;
}

function setup(
  overrides: Partial<RailProvider> = {},
  now = '2026-12-09T22:10:00+05:30',
  options: Partial<RailServiceOptions> = {},
) {
  const clock = new TestClock(now);
  const provider = fakeProvider(overrides);
  const service = new RailService({ provider, cache: new MemoryCache({ clock }), clock, ...options });
  return { clock, provider, service };
}

describe('RailService.getTrain', () => {
  it('merges timetable, geometry, live status and formation', async () => {
    const { service, provider, clock } = setup();
    const result = await service.getTrain('12951', '2026-12-09');

    expect(result).toMatchObject({ fetchedAt: clock.now(), cached: false, stale: false });
    expect(result.data).toMatchObject({
      number: '12951',
      date: '2026-12-09',
      route: [
        [72.82, 18.97],
        [73.61, 22.78],
        [77.22, 28.64],
      ],
      live: { status: 'running', lat: 22.78, lon: 73.61, lastStationCode: 'MMCT', nextStationCode: 'KOTA' },
      formation: ['ENG', 'A1', 'B1'],
    });
    expect(result.data.stops.map((stop) => stop.status)).toEqual(['departed', 'next', 'upcoming']);
    expect(provider.getTimetable).toHaveBeenCalledWith('12951');
    expect(provider.getLiveStatus).toHaveBeenCalledWith('12951', '2026-12-09');
    // The timetable already carries the coach order: no extra upstream call for it.
    expect(provider.getFormation).not.toHaveBeenCalled();
  });

  it('serves a repeat request entirely from cache', async () => {
    const { service, provider, clock } = setup();
    const first = await service.getTrain('12951', '2026-12-09');
    clock.advance(30 * SECOND);
    const second = await service.getTrain('12951', '2026-12-09');

    expect(second).toMatchObject({ cached: true, stale: false, fetchedAt: first.fetchedAt });
    expect(provider.getTimetable).toHaveBeenCalledTimes(1);
    expect(provider.getRouteGeometry).toHaveBeenCalledTimes(1);
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(1);
  });

  it('reads live status every 15 min on a long stretch, keeping the schedule for 24 h and the route for 7 days', async () => {
    // 22:10, next stop Kota at 03:15: more than 45 min away, so the reading lasts 15 min.
    const { service, provider, clock } = setup();
    await service.getTrain('12951', '2026-12-09');

    clock.advance(15 * MINUTE - 1);
    expect((await service.getTrain('12951', '2026-12-09')).cached).toBe(true);
    clock.advance(1);
    const refreshed = await service.getTrain('12951', '2026-12-09');
    expect(refreshed).toMatchObject({ cached: false, stale: false, fetchedAt: clock.now() });
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(2);
    expect(provider.getTimetable).toHaveBeenCalledTimes(1);
    expect(provider.getRouteGeometry).toHaveBeenCalledTimes(1);

    // A day later the journey is over (live is no longer asked for) and the schedule is fetched again.
    clock.advance(DAY);
    await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(2);
    expect(provider.getTimetable).toHaveBeenCalledTimes(2);
    expect(provider.getRouteGeometry).toHaveBeenCalledTimes(1);
  });

  it('reads live status every 5 min when the next stop is close, never more often', async () => {
    // 03:00, Kota due at 03:15.
    const { service, provider, clock } = setup({}, '2026-12-10T03:00:00+05:30');
    for (let i = 0; i < 10; i += 1) await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(1);
    clock.advance(5 * MINUTE - 1);
    await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(2);
  });

  it('takes the refresh intervals from its options', async () => {
    const { service, provider, clock } = setup({}, undefined, { liveRefresh: { baseMs: MINUTE, maxMs: 2 * MINUTE } });
    await service.getTrain('12951', '2026-12-09');
    clock.advance(2 * MINUTE);
    await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(2);
  });

  it('projects between readings: estimated, with the reading time kept', async () => {
    const { service, provider, clock } = setup();
    const first = await service.getTrain('12951', '2026-12-09');
    expect(first.data.live?.estimated).toBe(false);
    expect(first.readingAt).toBe(Date.parse('2026-12-09T22:09:00+05:30'));

    clock.advance(10 * MINUTE);
    const later = await service.getTrain('12951', '2026-12-09');
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(1);
    expect(later.cached).toBe(true);
    expect(later.readingAt).toBe(first.readingAt);
    expect(later.data.live).toMatchObject({ status: 'running', estimated: true, lastStationCode: 'MMCT', nextStationCode: 'KOTA' });
    expect(later.data.live?.lat).not.toBe(22.78);
  });

  it('only reads live status from 30 min before departure, and not after an arrived reading', async () => {
    const arrived = { ...liveSnapshot, status: 'arrived' as const };
    const getLiveStatus = vi.fn<RailProvider['getLiveStatus']>().mockResolvedValue(liveSnapshot);
    const { service, clock } = setup({ getLiveStatus }, '2026-12-09T16:29:00+05:30');
    await service.getTrain('12951', '2026-12-09');
    expect(getLiveStatus).not.toHaveBeenCalled();
    clock.advance(MINUTE);
    await service.getTrain('12951', '2026-12-09');
    expect(getLiveStatus).toHaveBeenCalledTimes(1);

    getLiveStatus.mockResolvedValue(arrived);
    clock.set('2026-12-10T08:40:00+05:30');
    expect((await service.getTrain('12951', '2026-12-09')).data.live?.status).toBe('arrived');
    clock.advance(DAY);
    await service.getTrain('12951', '2026-12-09');
    expect(getLiveStatus).toHaveBeenCalledTimes(2);
    expect(FINISHED_RUN_TTL_MS).toBeGreaterThan(DAY);
  });

  it('picks the run on the way when no date is given, so dated and undated requests share a reading', async () => {
    // 02:00 on the 10th: "today" is the 10th, but the run on the way started on the 9th.
    const { service, provider } = setup({}, '2026-12-10T02:00:00+05:30');
    const result = await service.getTrain('12951');
    expect(provider.getLiveStatus).toHaveBeenCalledWith('12951', '2026-12-09');
    expect(result.data.date).toBe('2026-12-09');
    expect(result.data.stops[0]?.scheduledDeparture).toBe('2026-12-09T17:00:00+05:30');
    expect((await service.getTrain('12951', '2026-12-09')).cached).toBe(true);
    expect(provider.getLiveStatus).toHaveBeenCalledTimes(1);
  });

  it('refuses a date the train does not leave on instead of inventing a journey', async () => {
    const weekly = { ...timetable, runningDays: ['MON', 'FRI'] };
    const { service, provider } = setup({ getTimetable: vi.fn(async () => weekly) });
    // 2026-12-09 is a Wednesday.
    // Its own code, so the app does not mistake it for an unknown train and move to another run.
    await expect(service.getTrain('12951', '2026-12-09')).rejects.toMatchObject({
      code: 'not_running',
      httpStatus: 404,
      message: expect.stringContaining('It leaves on Mon, Fri.'),
    });
    expect(provider.getLiveStatus).not.toHaveBeenCalled();
    // 2026-12-11 is a Friday.
    expect((await service.getTrain('12951', '2026-12-11')).data.date).toBe('2026-12-11');
  });

  it('keeps the run on the way even when the provider has no live data for it', async () => {
    const { service } = setup({ getLiveStatus: vi.fn(async () => null) }, '2026-12-10T02:00:00+05:30');
    const result = await service.getTrain('12951');
    expect(result.data.date).toBe('2026-12-09');
    expect(result.data.live).toBeNull();
    expect(result.data.stops.map((stop) => stop.status)).toEqual(['departed', 'next', 'upcoming']);
  });

  it('moves on to the next run once the last one has arrived', async () => {
    const getLiveStatus = vi.fn<RailProvider['getLiveStatus']>().mockResolvedValue({ ...liveSnapshot, delayMinutes: 90 });
    const { service, clock } = setup({ getLiveStatus }, '2026-12-10T08:00:00+05:30');
    expect((await service.getTrain('12951')).data.date).toBe('2026-12-09');
    // 90 min late: still followed at 10:30, an hour past the scheduled arrival.
    clock.set('2026-12-10T10:30:00+05:30');
    expect((await service.getTrain('12951')).data.date).toBe('2026-12-09');
    getLiveStatus.mockResolvedValue({ ...liveSnapshot, status: 'arrived' });
    clock.advance(15 * MINUTE);
    expect((await service.getTrain('12951')).data.date).toBe('2026-12-09');
    // The arrived reading closes that run: the next request shows today's, without a live call.
    const today = await service.getTrain('12951');
    expect(today.data.date).toBe('2026-12-10');
    expect(today.data.live).toBeNull();
    expect(getLiveStatus).toHaveBeenCalledTimes(3);
  });

  it('shows the next run, without a live call, once the last one is well past its arrival and was never read', async () => {
    const { service, provider } = setup({}, '2026-12-10T12:00:00+05:30');
    const result = await service.getTrain('12951');
    expect(result.data.date).toBe('2026-12-10');
    expect(result.data.live).toBeNull();
    expect(provider.getLiveStatus).not.toHaveBeenCalled();
  });

  it('does not spend a live request on a run far in the future or long finished', async () => {
    const { service, provider } = setup();
    const future = await service.getTrain('12951', '2026-12-20');
    const past = await service.getTrain('12951', '2026-12-01');
    expect(provider.getLiveStatus).not.toHaveBeenCalled();
    expect(future.data.live).toBeNull();
    expect(future.data.stops.map((stop) => stop.status)).toEqual(['next', 'upcoming', 'upcoming']);
    expect(past.data.stops.map((stop) => stop.status)).toEqual(['departed', 'departed', 'departed']);
  });

  it('ignores a live snapshot that belongs to a different run', async () => {
    const { service } = setup({ getLiveStatus: vi.fn(async () => ({ ...liveSnapshot, startDate: '2026-12-08' })) });
    const result = await service.getTrain('12951', '2026-12-09');
    expect(result.data.live).toBeNull();
    expect(result.data.date).toBe('2026-12-09');
  });

  it.each([
    ['fails', new UpstreamUnavailableError()],
    ['is out of budget', new RateLimitedError()],
    ['has no such run', new NotFoundError('That train does not run on the requested date.')],
  ])('still answers from the schedule when the live call %s', async (_name, failure) => {
    const { service } = setup({ getLiveStatus: vi.fn().mockRejectedValue(failure) });
    const result = await service.getTrain('12951', '2026-12-09');
    expect(result.data.live).toBeNull();
    expect(result.data.stops.map((stop) => stop.status)).toEqual(['departed', 'next', 'upcoming']);
    expect(result.stale).toBe(false);
  });

  it('falls back to stop coordinates when geometry is unavailable', async () => {
    const { service } = setup({ getRouteGeometry: vi.fn().mockRejectedValue(new UpstreamUnavailableError()) });
    const result = await service.getTrain('12951', '2026-12-09');
    expect(result.data.route).toEqual([
      [72.82, 18.97],
      [75.85, 25.18],
      [77.22, 28.64],
    ]);
  });

  it('asks for the formation only when the timetable has none, and copes when that fails too', async () => {
    const bare = { ...timetable, formation: [] };
    const withFormation = setup({ getTimetable: vi.fn(async () => bare) });
    expect((await withFormation.service.getTrain('12951', '2026-12-09')).data.formation).toEqual(['ENG', 'H1']);
    expect(withFormation.provider.getFormation).toHaveBeenCalledTimes(1);

    const without = setup({
      getTimetable: vi.fn(async () => bare),
      getFormation: vi.fn().mockRejectedValue(new NotFoundError('No coach data.')),
    });
    expect((await without.service.getTrain('12951', '2026-12-09')).data.formation).toEqual([]);
  });

  it('serves stale data, marked as such, when the upstream fails after the cache expired', async () => {
    const getLiveStatus = vi.fn<RailProvider['getLiveStatus']>().mockResolvedValueOnce(liveSnapshot).mockRejectedValue(new UpstreamUnavailableError());
    const { service, clock } = setup({ getLiveStatus });
    const first = await service.getTrain('12951', '2026-12-09');

    clock.advance(15 * MINUTE);
    const second = await service.getTrain('12951', '2026-12-09');
    expect(second).toMatchObject({ cached: true, stale: true, fetchedAt: first.fetchedAt });
    // Still projected from the old reading.
    expect(second.data.live).toMatchObject({ status: 'running', estimated: true });
  });

  it('serves a stale schedule when the budget runs out', async () => {
    const getTimetable = vi.fn<RailProvider['getTimetable']>().mockResolvedValueOnce(timetable).mockRejectedValue(new RateLimitedError());
    const { service, clock } = setup({ getTimetable });
    await service.getTrain('12951', '2026-12-20');

    clock.advance(TTL.schedule + HOUR);
    const later = await service.getTrain('12951', '2026-12-20');
    expect(later.stale).toBe(true);
    expect(later.data.number).toBe('12951');
  });

  it('fails with the typed error when the schedule itself cannot be had', async () => {
    const down = setup({ getTimetable: vi.fn().mockRejectedValue(new UpstreamUnavailableError()) });
    await expect(down.service.getTrain('12951')).rejects.toBeInstanceOf(UpstreamUnavailableError);

    const limited = setup({ getTimetable: vi.fn().mockRejectedValue(new RateLimitedError()) });
    await expect(limited.service.getTrain('12951')).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('remembers an unknown train instead of asking the upstream again', async () => {
    const { service, provider } = setup({ getTimetable: vi.fn().mockRejectedValue(new NotFoundError('That train was not found.')) });
    await expect(service.getTrain('99999')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getTrain('99999')).rejects.toBeInstanceOf(NotFoundError);
    expect(provider.getTimetable).toHaveBeenCalledTimes(1);
    expect(provider.getLiveStatus).not.toHaveBeenCalled();
  });

  it('honours the provider cache cap', async () => {
    const { service, provider, clock } = setup({ maxCacheTtlMs: 30 * SECOND });
    await service.getTrain('12951', '2026-12-09');
    clock.advance(30 * SECOND);
    await service.getTrain('12951', '2026-12-09');
    expect(provider.getTimetable).toHaveBeenCalledTimes(2);
  });
});

describe('RailService.getPnr', () => {
  it('does not ask for a prediction when everyone is confirmed', async () => {
    const { service, provider } = setup();
    const result = await service.getPnr('8524631907');
    expect(result.data.confirmationChance).toBeNull();
    expect(provider.getPnrPrediction).not.toHaveBeenCalled();
  });

  it('does not ask for a confirmation chance unless PNR prediction is on', async () => {
    const { service, provider } = setup({ getPnrStatus: vi.fn(async () => pnr(false)) });
    expect((await service.getPnr('8524631907')).data.confirmationChance).toBeNull();
    expect(provider.getPnrPrediction).not.toHaveBeenCalled();
  });

  it('keeps an open PNR for 30 min and asks for a new chance only when a status changes', async () => {
    const getPnrStatus = vi.fn<RailProvider['getPnrStatus']>().mockResolvedValue(pnr(false));
    const { service, provider, clock } = setup({ getPnrStatus }, undefined, { pnrPrediction: true });
    const first = await service.getPnr('8524631907');
    expect(first.data.confirmationChance).toBe(0.82);
    expect(first.cached).toBe(false);

    clock.advance(PNR_OPEN_TTL_MS - 1);
    expect((await service.getPnr('8524631907')).cached).toBe(true);
    clock.advance(1);
    expect((await service.getPnr('8524631907')).data.confirmationChance).toBe(0.82);
    expect(getPnrStatus).toHaveBeenCalledTimes(2);
    // Same statuses: the chance is not asked for again.
    expect(provider.getPnrPrediction).toHaveBeenCalledTimes(1);

    getPnrStatus.mockResolvedValue({ ...pnr(false), passengers: [pnr(false).passengers[0]!, { ...pnr(false).passengers[1]!, currentStatus: 'RAC 2' }] });
    clock.advance(PNR_OPEN_TTL_MS);
    await service.getPnr('8524631907');
    expect(provider.getPnrPrediction).toHaveBeenCalledTimes(2);
  });

  it('asks for no chance once the journey is over', async () => {
    const { service, provider } = setup({ getPnrStatus: vi.fn(async () => pnr(false)) }, '2026-12-20T10:00:00+05:30', { pnrPrediction: true });
    expect((await service.getPnr('8524631907')).data.confirmationChance).toBeNull();
    expect(provider.getPnrPrediction).not.toHaveBeenCalled();
  });

  it('keeps a PNR whose chart is prepared until the journey ends, and never asks again after it', async () => {
    const { service, provider, clock } = setup({ getPnrStatus: vi.fn(async () => ({ ...pnr(true), chartPrepared: true })) });
    await service.getPnr('8524631907');
    // Journey of the 9th: over by midnight of the 12th.
    clock.set('2026-12-11T23:59:00+05:30');
    expect((await service.getPnr('8524631907')).cached).toBe(true);
    clock.set('2026-12-12T00:00:00+05:30');
    expect((await service.getPnr('8524631907')).cached).toBe(false);
    clock.advance(20 * DAY);
    expect((await service.getPnr('8524631907')).cached).toBe(true);
    expect(provider.getPnrStatus).toHaveBeenCalledTimes(2);
  });

  it('returns the status without a chance when the prediction fails', async () => {
    const { service } = setup(
      {
        getPnrStatus: vi.fn(async () => pnr(false)),
        getPnrPrediction: vi.fn().mockRejectedValue(new UpstreamUnavailableError()),
      },
      undefined,
      { pnrPrediction: true },
    );
    const result = await service.getPnr('8524631907');
    expect(result.data.confirmationChance).toBeNull();
    expect(result.data.passengers).toHaveLength(2);
  });

  it('propagates not found', async () => {
    const { service } = setup({ getPnrStatus: vi.fn().mockRejectedValue(new NotFoundError('No booking was found for that PNR.')) });
    await expect(service.getPnr('0000000000')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('RailService.getStationBoard', () => {
  const late = {
    ...board.entries[0]!,
    trainNumber: '12260',
    scheduledDeparture: '2026-12-10T03:00:00+05:30',
    expectedDeparture: '2026-12-10T03:00:00+05:30',
    delayMinutes: 0,
  };

  it('serves departures and arrivals from a single upstream call', async () => {
    const { service, provider } = setup();
    const departures = await service.getStationBoard('NDLS', 'departures', 4);
    const arrivals = await service.getStationBoard('NDLS', 'arrivals', 4);

    expect(departures.data.station).toEqual({ code: 'NDLS', name: 'New Delhi' });
    expect(departures.data.rows.map((row) => [row.trainNumber, row.status])).toEqual([['12302', 'late']]);
    expect(arrivals.data.rows.map((row) => [row.trainNumber, row.status])).toEqual([['12951', 'arrived']]);
    expect(arrivals.cached).toBe(true);
    expect(provider.getStationBoard).toHaveBeenCalledTimes(1);
    expect(provider.getStationBoard).toHaveBeenCalledWith('NDLS', 8);
  });

  it('reads the widest window once for every window, narrows it, and refreshes after 5 min', async () => {
    const { service, provider, clock } = setup({ getStationBoard: vi.fn(async () => ({ ...board, entries: [...board.entries, late] })) });
    // 22:10 + 4 h is 02:10: the 03:00 departure is only in the 8 h window.
    expect((await service.getStationBoard('NDLS', 'departures', 4)).data.rows.map((row) => row.trainNumber)).toEqual(['12302']);
    expect((await service.getStationBoard('NDLS', 'departures', 8)).data.rows.map((row) => row.trainNumber)).toEqual(['12302', '12260']);
    expect(provider.getStationBoard).toHaveBeenCalledTimes(1);

    clock.advance(TTL.stationBoard - 1);
    await service.getStationBoard('NDLS', 'departures', 2);
    expect(provider.getStationBoard).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await service.getStationBoard('NDLS', 'departures', 4);
    expect(provider.getStationBoard).toHaveBeenCalledTimes(2);
  });
});

describe('RailService.getPunctuality', () => {
  it('merges the disruptions of that train only', async () => {
    const { service } = setup();
    const result = await service.getPunctuality('12951');
    expect(result.data).toEqual({
      averageDelayMinutes: 12,
      onTimePercent: 71,
      stations: [{ code: 'KOTA', name: 'Kota Jn', averageDelayMinutes: 11 }],
      recentRuns: [{ date: '2026-12-08', delayMinutes: 31 }],
      disruptions: [{ title: 'Diverted', detail: 'Via Nagda.' }],
    });
  });

  it('shares one disruptions call between trains and caches for 6 h', async () => {
    const { service, provider, clock } = setup();
    await service.getPunctuality('12951');
    await service.getPunctuality('12302');
    expect(provider.getPunctuality).toHaveBeenCalledTimes(2);
    expect(provider.getDisruptions).toHaveBeenCalledTimes(1);

    clock.advance(TTL.punctuality);
    await service.getPunctuality('12951');
    expect(provider.getDisruptions).toHaveBeenCalledTimes(2);
  });

  it('returns no disruptions when that call fails', async () => {
    const { service } = setup({ getDisruptions: vi.fn().mockRejectedValue(new RateLimitedError()) });
    expect((await service.getPunctuality('12951')).data.disruptions).toEqual([]);
  });
});

describe('RailService search and between', () => {
  it('normalises the query so equivalent searches share a cache entry', async () => {
    const { service, provider } = setup();
    await service.searchTrains('  Rajdhani ');
    const second = await service.searchTrains('rajdhani');
    expect(second.cached).toBe(true);
    expect(provider.searchTrains).toHaveBeenCalledTimes(1);
    expect(provider.searchTrains).toHaveBeenCalledWith('rajdhani');

    await service.searchStations('Delhi');
    expect(provider.searchStations).toHaveBeenCalledWith('delhi');
  });

  it('caches trains between stations per pair and date', async () => {
    const { service, provider } = setup();
    await service.getTrainsBetween('MMCT', 'NDLS', '2026-12-09');
    await service.getTrainsBetween('MMCT', 'NDLS', '2026-12-09');
    await service.getTrainsBetween('NDLS', 'MMCT', '2026-12-09');
    await service.getTrainsBetween('MMCT', 'NDLS', '2026-12-10');
    expect(provider.getTrainsBetween).toHaveBeenCalledTimes(3);
  });

  it('propagates unexpected errors untouched', async () => {
    const { service } = setup({ getRouteGeometry: vi.fn().mockRejectedValue(new TypeError('bug in mapper')) });
    await expect(service.getTrain('12951', '2026-12-09')).rejects.toBeInstanceOf(TypeError);
  });
});
