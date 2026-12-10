import { describe, expect, it } from 'vitest';
import { TrainSchema, type LonLat } from '../../src/domain/contract.js';
import type { LiveSnapshot, Timetable } from '../../src/domain/model.js';
import { MAX_ROUTE_POINTS, assembleTrain } from '../../src/services/assembleTrain.js';

/** 17:00 day 1 → 08:32 day 2, three stops. */
const timetable: Timetable = {
  number: '12951',
  name: 'Mumbai Rajdhani',
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'NDLS', name: 'New Delhi' },
  distanceKm: 1386,
  durationMinutes: 932,
  stops: [
    { code: 'MMCT', name: 'Mumbai Central', lat: 18.97, lon: 72.82, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 1020, platform: '5' },
    { code: 'KOTA', name: 'Kota Jn', lat: 25.18, lon: 75.85, distanceKm: 919, arrivalOffsetMinutes: 1440 + 195, departureOffsetMinutes: 1440 + 205, platform: '1' },
    { code: 'NDLS', name: 'New Delhi', lat: 28.64, lon: 77.22, distanceKm: 1386, arrivalOffsetMinutes: 1440 + 512, departureOffsetMinutes: null, platform: '3' },
  ],
  formation: ['ENG', 'A1'],
};

const live = (overrides: Partial<LiveSnapshot>): LiveSnapshot => ({
  startDate: '2026-12-09',
  status: 'running',
  lat: null,
  lon: null,
  speedKmh: null,
  delayMinutes: null,
  lastStationCode: null,
  nextStationCode: null,
  description: null,
  updatedAt: null,
  stops: [],
  ...overrides,
});

const assemble = (now: string, snapshot: LiveSnapshot | null = null, extra: Partial<Parameters<typeof assembleTrain>[0]> = {}) => {
  const train = assembleTrain({
    timetable,
    date: '2026-12-09',
    live: snapshot,
    geometry: [],
    formation: timetable.formation,
    nowMs: Date.parse(now),
    liveFetchedAtMs: Date.parse(now),
    ...extra,
  });
  // Whatever goes in, what comes out must satisfy the contract.
  expect(TrainSchema.parse(train)).toEqual(train);
  return train;
};

describe('assembleTrain without live data', () => {
  it('resolves the timetable against the journey date, across midnight', () => {
    const train = assemble('2026-12-09T10:00:00+05:30');
    expect(train).toMatchObject({ number: '12951', date: '2026-12-09', distanceKm: 1386, durationMinutes: 932, live: null });
    expect(train.stops.map((s) => [s.code, s.day, s.scheduledArrival, s.scheduledDeparture])).toEqual([
      ['MMCT', 1, null, '2026-12-09T17:00:00+05:30'],
      ['KOTA', 2, '2026-12-10T03:15:00+05:30', '2026-12-10T03:25:00+05:30'],
      ['NDLS', 2, '2026-12-10T08:32:00+05:30', null],
    ]);
    // With nothing live, expected equals scheduled and there is no delay.
    for (const stop of train.stops) {
      expect(stop.expectedArrival).toBe(stop.scheduledArrival);
      expect(stop.expectedDeparture).toBe(stop.scheduledDeparture);
      expect(stop.delayMinutes).toBe(0);
    }
  });

  it.each([
    ['2026-12-09T16:59:00+05:30', ['next', 'upcoming', 'upcoming']],
    ['2026-12-09T17:00:00+05:30', ['departed', 'next', 'upcoming']],
    ['2026-12-10T03:20:00+05:30', ['departed', 'next', 'upcoming']],
    ['2026-12-10T03:25:00+05:30', ['departed', 'departed', 'next']],
    ['2026-12-10T08:32:00+05:30', ['departed', 'departed', 'departed']],
  ])('derives stop statuses from the clock at %s', (now, statuses) => {
    expect(assemble(now).stops.map((s) => s.status)).toEqual(statuses);
  });

  it('uses the stop coordinates as the route when there is no geometry', () => {
    expect(assemble('2026-12-09T10:00:00+05:30').route).toEqual([
      [72.82, 18.97],
      [75.85, 25.18],
      [77.22, 28.64],
    ]);
  });

  it('prefers real geometry and thins it for the phone', () => {
    const geometry = Array.from({ length: 5000 }, (_, i): LonLat => [72 + i / 1000, 19 + i / 1000]);
    const train = assemble('2026-12-09T10:00:00+05:30', null, { geometry });
    expect(train.route).toHaveLength(MAX_ROUTE_POINTS);
    expect(train.route[0]).toEqual(geometry[0]);
    expect(train.route.at(-1)).toEqual(geometry.at(-1));
  });

  it('fills in distance and duration when the timetable lacks them, and survives missing coordinates', () => {
    const bare: Timetable = {
      ...timetable,
      distanceKm: null,
      durationMinutes: null,
      stops: timetable.stops.map((stop, index) => (index === 1 ? { ...stop, lat: null, lon: null, platform: null } : stop)),
    };
    const train = assemble('2026-12-09T10:00:00+05:30', null, { timetable: bare });
    expect(train.distanceKm).toBe(1386);
    expect(train.durationMinutes).toBe(932);
    expect(train.stops[1]).toMatchObject({ lat: null, lon: null, platform: null });
    expect(train.route).toHaveLength(2);
  });
});

describe('assembleTrain with live data', () => {
  const running = live({
    status: 'running',
    lat: 22.78,
    lon: 73.61,
    speedKmh: 118,
    delayMinutes: 12,
    nextStationCode: 'KOTA',
    description: 'Near Godhra',
    updatedAt: '2026-12-09T22:09:30+05:30',
  });

  it('builds the live block and names stops of this response', () => {
    const train = assemble('2026-12-09T22:10:00+05:30', running);
    expect(train.live).toEqual({
      status: 'running',
      lat: 22.78,
      lon: 73.61,
      speedKmh: 118,
      delayMinutes: 12,
      lastStationCode: 'MMCT',
      nextStationCode: 'KOTA',
      description: 'Near Godhra',
      updatedAt: '2026-12-09T22:09:30+05:30',
      // A 30 s old reading with a reported position is shown as it is.
      estimated: false,
    });
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'next', 'upcoming']);
  });

  it('carries the running delay to the stops ahead, not to those behind', () => {
    const train = assemble('2026-12-09T22:10:00+05:30', running);
    expect(train.stops.map((s) => [s.delayMinutes, s.expectedArrival, s.expectedDeparture])).toEqual([
      [0, null, '2026-12-09T17:00:00+05:30'],
      [12, '2026-12-10T03:27:00+05:30', '2026-12-10T03:37:00+05:30'],
      [12, '2026-12-10T08:44:00+05:30', null],
    ]);
  });

  it('lets per-stop live data win: times, delay, platform and progress', () => {
    const snapshot = live({
      status: 'running',
      delayMinutes: 30,
      nextStationCode: 'NDLS', // contradicted by the per-stop states below, which take precedence
      stops: [
        { code: 'MMCT', state: 'departed', expectedArrival: null, expectedDeparture: '2026-12-09T17:07:54+05:30', delayMinutes: 8, platform: '4' },
        { code: 'KOTA', state: 'at_station', expectedArrival: '2026-12-10T03:40:00+05:30', expectedDeparture: null, delayMinutes: 25, platform: null },
      ],
    });
    const train = assemble('2026-12-10T03:41:00+05:30', snapshot);
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'next', 'upcoming']);
    expect(train.stops[0]).toMatchObject({ delayMinutes: 8, expectedDeparture: '2026-12-09T17:07:54+05:30', platform: '4' });
    expect(train.stops[1]).toMatchObject({
      delayMinutes: 25,
      expectedArrival: '2026-12-10T03:40:00+05:30',
      // No live departure time: scheduled 03:25 plus the stop's own 25 minutes.
      expectedDeparture: '2026-12-10T03:50:00+05:30',
      platform: '1',
    });
    // No per-stop data for the terminus: it inherits the train's current delay.
    expect(train.stops[2]).toMatchObject({ delayMinutes: 30, expectedArrival: '2026-12-10T09:02:00+05:30' });
    expect(train.live).toMatchObject({ lastStationCode: 'MMCT', nextStationCode: 'KOTA', delayMinutes: 30 });
  });

  it('trusts a running train over the clock', () => {
    // Long past the scheduled arrival, but the provider says it is still on the way.
    const train = assemble('2026-12-10T11:00:00+05:30', live({ status: 'running', delayMinutes: 200 }));
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'departed', 'next']);
    expect(train.live).toMatchObject({ lastStationCode: 'KOTA', nextStationCode: 'NDLS' });
  });

  it('places a train without a reported position between the stops, by time, and flags it as estimated', () => {
    // Left Kota at 03:25, due in New Delhi at 08:32: 35 of 307 minutes done.
    const train = assemble('2026-12-10T04:00:00+05:30', live({ status: 'running', nextStationCode: 'NDLS' }));
    expect(train.live).toMatchObject({
      lat: 25.57446,
      lon: 76.00619,
      speedKmh: 91,
      delayMinutes: 0,
      lastStationCode: 'KOTA',
      nextStationCode: 'NDLS',
      description: 'Between Kota Jn and New Delhi',
      updatedAt: '2026-12-10T04:00:00+05:30',
      estimated: true,
    });
  });

  it('marks every stop departed once arrived', () => {
    const train = assemble('2026-12-10T08:40:00+05:30', live({ status: 'arrived' }));
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'departed', 'departed']);
    expect(train.live).toMatchObject({
      status: 'arrived',
      lat: 28.64,
      lon: 77.22,
      lastStationCode: 'NDLS',
      nextStationCode: 'NDLS',
      description: 'Arrived at New Delhi',
    });
  });

  it('ends at the last served stop when the timetable end is skipped', () => {
    const shortened = live({
      status: 'running',
      updatedAt: '2026-12-09T22:00:00+05:30',
      stops: [
        { code: 'MMCT', state: 'departed', expectedArrival: null, expectedDeparture: null, delayMinutes: 0, platform: null },
        { code: 'KOTA', state: 'upcoming', expectedArrival: null, expectedDeparture: null, delayMinutes: null, platform: null },
        { code: 'NDLS', state: 'skipped', expectedArrival: null, expectedDeparture: null, delayMinutes: null, platform: null },
      ],
    });
    // Projected past Kota's departure, the run is over at Kota.
    const projected = assemble('2026-12-10T04:00:00+05:30', shortened);
    expect(projected.live).toMatchObject({
      status: 'arrived',
      lat: 25.18,
      lon: 75.85,
      lastStationCode: 'KOTA',
      nextStationCode: 'KOTA',
      description: 'Arrived at Kota Jn',
    });

    // The same when the provider itself says it has arrived.
    const reported = assemble('2026-12-10T04:00:00+05:30', { ...shortened, status: 'arrived' });
    expect(reported.live).toMatchObject({ lastStationCode: 'KOTA', nextStationCode: 'KOTA', description: 'Arrived at Kota Jn' });
  });

  it.each([
    ['not_started', 'Yet to depart Mumbai Central'],
    ['cancelled', 'Cancelled'],
  ] as const)('keeps the origin as the next stop when %s, whatever the clock says', (status, description) => {
    const train = assemble('2026-12-09T19:00:00+05:30', live({ status, delayMinutes: 45 }));
    expect(train.stops.map((s) => s.status)).toEqual(['next', 'upcoming', 'upcoming']);
    expect(train.stops.every((s) => s.delayMinutes === 0)).toBe(true);
    expect(train.live).toMatchObject({ lat: 18.97, lon: 72.82, lastStationCode: 'MMCT', nextStationCode: 'MMCT', description });
  });

  it('ignores live updates for stations that are not in the timetable', () => {
    const snapshot = live({
      status: 'running',
      nextStationCode: 'GDA',
      stops: [{ code: 'GDA', state: null, expectedArrival: null, expectedDeparture: null, delayMinutes: 99, platform: '9' }],
    });
    const train = assemble('2026-12-09T22:10:00+05:30', snapshot);
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'next', 'upcoming']);
    expect(train.stops.every((s) => s.delayMinutes === 0)).toBe(true);
  });
});

describe('assembleTrain: stations without a stop', () => {
  // Two stations the train runs through between Mumbai (17:00, 0 km) and Kota (03:15, 919 km).
  const withPassing: Timetable = {
    ...timetable,
    stops: [
      {
        ...timetable.stops[0]!,
        passing: [
          { code: 'BRC', name: 'Vadodara Jn', lat: 22.31, lon: 73.18, distanceKm: 392 },
          { code: 'RTM', name: 'Ratlam Jn', lat: 23.33, lon: 75.04, distanceKm: 653 },
        ],
      },
      ...timetable.stops.slice(1),
    ],
  };
  const passing = (train: ReturnType<typeof assemble>) => train.stops[0]!.passing.map((p) => [p.code, p.scheduledPass, p.expectedPass, p.status]);

  it('times them by distance and places the train by the clock when there is no live data', () => {
    const train = assemble('2026-12-09T22:00:00+05:30', null, { timetable: withPassing });
    expect(passing(train)).toEqual([
      ['BRC', '2026-12-09T21:22:00+05:30', '2026-12-09T21:22:00+05:30', 'passed'],
      ['RTM', '2026-12-10T00:17:00+05:30', '2026-12-10T00:17:00+05:30', 'next'],
    ]);
    expect(train.stops[0]!.passing[0]).toMatchObject({ name: 'Vadodara Jn', lat: 22.31, lon: 73.18, distanceKm: 392 });
    // Halts are untouched: Kota is still the next stop, and the other stops have none.
    expect(train.stops.map((s) => s.status)).toEqual(['departed', 'next', 'upcoming']);
    expect(train.stops.slice(1).map((s) => s.passing)).toEqual([[], []]);
  });

  it('carries the running delay into the expected times and follows the reported place', () => {
    const reading = live({ delayMinutes: 12, nextStationCode: 'KOTA', updatedAt: '2026-12-09T22:09:30+05:30', location: { code: null, name: 'Ratlam', distanceKm: null } });
    const train = assemble('2026-12-09T22:10:00+05:30', reading, { timetable: withPassing });
    // By the clock the train would be short of Ratlam; the reading says it is past it.
    expect(passing(train)).toEqual([
      ['BRC', '2026-12-09T21:22:00+05:30', '2026-12-09T21:34:00+05:30', 'passed'],
      ['RTM', '2026-12-10T00:17:00+05:30', '2026-12-10T00:29:00+05:30', 'passed'],
    ]);
    expect(train.stops[1]!.status).toBe('next');
  });

  it('shows them all upcoming before the run and all passed after it', () => {
    const before = assemble('2026-12-09T12:00:00+05:30', null, { timetable: withPassing });
    expect(before.stops[0]!.passing.map((p) => p.status)).toEqual(['upcoming', 'upcoming']);
    const after = assemble('2026-12-10T12:00:00+05:30', null, { timetable: withPassing });
    expect(after.stops[0]!.passing.map((p) => p.status)).toEqual(['passed', 'passed']);
  });

  it('gives every stop an empty list when the timetable has none', () => {
    expect(assemble('2026-12-09T22:00:00+05:30').stops.map((s) => s.passing)).toEqual([[], [], []]);
  });
});
