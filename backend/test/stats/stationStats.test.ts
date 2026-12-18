import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StationStatsSchema, type Train, type TrainLive, type TrainStop } from '../../src/domain/contract.js';
import type { BoardEntry, LiveSnapshot, StationBoardData, Timetable } from '../../src/domain/model.js';
import { knownRegion, regionFromCoordinates, regionOf } from '../../src/data/regions.js';
import { toIstIso } from '../../src/domain/time.js';
import type { RailProvider } from '../../src/providers/RailProvider.js';
import { MemoryCache } from '../../src/services/cache.js';
import { RailService } from '../../src/services/RailService.js';
import {
  JsonFileStationStatsRepository,
  MemoryStationStatsRepository,
  type StationObservation,
  type StationStatsRepository,
} from '../../src/stats/StationStatsRepository.js';
import { StationStatsService, severityOf } from '../../src/stats/StationStatsService.js';
import { HOUR, MINUTE, TestClock } from '../helpers.js';

const at = (time: string): string => `2026-12-10T${time}:00+05:30`;
const ms = (time: string): number => Date.parse(at(time));
const NOW = at('12:00');

const stop = (code: string, fields: Partial<TrainStop> = {}): TrainStop => ({
  code,
  name: `${code} Jn`,
  lat: null,
  lon: null,
  distanceKm: null,
  day: 1,
  scheduledArrival: null,
  scheduledDeparture: null,
  expectedArrival: null,
  expectedDeparture: null,
  delayMinutes: 0,
  platform: null,
  status: 'upcoming',
  passing: [],
  ...fields,
});

const live = (status: TrainLive['status'] = 'running'): TrainLive => ({
  status,
  lat: null,
  lon: null,
  speedKmh: null,
  delayMinutes: 0,
  lastStationCode: 'BRC',
  nextStationCode: 'RTM',
  description: '',
  updatedAt: NOW,
  estimated: false,
});

/** Left Mumbai Central 10:00 (10:05), Vadodara 11:00 to 11:05 (11:30 to 11:40), due at Ratlam 13:00 (13:35). */
const train = (fields: Partial<Train> = {}): Train => ({
  number: '12951',
  name: 'Mumbai Rajdhani',
  date: '2026-12-10',
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'RTM', name: 'Ratlam Jn' },
  distanceKm: null,
  durationMinutes: 180,
  stops: [
    stop('MMCT', { name: 'Mumbai Central', lat: 18.97, lon: 72.82, scheduledDeparture: at('10:00'), expectedDeparture: at('10:05'), status: 'departed' }),
    stop('BRC', {
      name: 'Vadodara Jn',
      lat: 22.31,
      lon: 73.18,
      scheduledArrival: at('11:00'),
      scheduledDeparture: at('11:05'),
      expectedArrival: at('11:30'),
      expectedDeparture: at('11:40'),
      delayMinutes: 35,
      status: 'departed',
    }),
    stop('RTM', { name: 'Ratlam Jn', scheduledArrival: at('13:00'), expectedArrival: at('13:35'), delayMinutes: 35, status: 'next' }),
  ],
  route: [],
  live: live(),
  formation: [],
  ...fields,
});

const entry = (trainNumber: string, fields: Partial<BoardEntry> = {}): BoardEntry => ({
  trainNumber,
  trainName: `Train ${trainNumber}`,
  origin: { code: 'MMCT', name: 'Mumbai Central' },
  destination: { code: 'NDLS', name: 'New Delhi' },
  platform: null,
  state: 'departed',
  scheduledArrival: null,
  scheduledDeparture: null,
  expectedArrival: null,
  expectedDeparture: null,
  delayMinutes: null,
  ...fields,
});

const board = (entries: BoardEntry[], code = 'NDLS', name = 'New Delhi'): StationBoardData => ({ station: { code, name }, entries });

const observation = (fields: Partial<StationObservation> = {}): StationObservation => ({
  station: 'NDLS',
  trainNumber: '12951',
  date: '2026-12-10',
  kind: 'dep',
  delayMinutes: 0,
  cancelled: false,
  at: ms('11:00'),
  ...fields,
});

function setup(options: { now?: string; repository?: StationStatsRepository; maxEntries?: number } = {}) {
  const clock = new TestClock(options.now ?? NOW);
  const repository = options.repository ?? new MemoryStationStatsRepository();
  const stats = new StationStatsService({ repository, clock, persistDelayMs: 0, maxEntries: options.maxEntries });
  return { clock, repository, stats };
}

/** Saves `observations` and builds a service that loads them. */
function seeded(observations: StationObservation[], now = NOW) {
  const repository = new MemoryStationStatsRepository();
  repository.save({ observations, stations: {} });
  return setup({ now, repository });
}

describe('StationStatsService recording', () => {
  it('removes a finished run immediately and rejects old projections and missing coordinates', () => {
    const { stats } = setup();
    const reading = { ...live(), lat: 22, lon: 73 };
    stats.recordTrain(train({ live: reading }));
    expect(stats.runningTrains()).toHaveLength(1);
    stats.recordTrain(train({ live: live('arrived') }));
    expect(stats.runningTrains()).toEqual([]);
    stats.recordTrain(train({ live: { ...reading, estimated: true, updatedAt: at('11:39') } }));
    stats.recordTrain(train({ live: live() }));
    expect(stats.runningTrains()).toEqual([]);
  });

  it('records arrivals and departures of a train with a live reading that have happened or are due', () => {
    const { stats, repository } = setup();
    stats.recordTrain(train());
    const saved = repository.load();
    expect(saved.observations).toEqual([
      observation({ station: 'MMCT', kind: 'dep', delayMinutes: 5, at: ms('10:05') }),
      observation({ station: 'BRC', kind: 'arr', delayMinutes: 30, at: ms('11:30') }),
      observation({ station: 'BRC', kind: 'dep', delayMinutes: 35, at: ms('11:40') }),
    ]);
    // Ratlam (13:00, now expected 13:35) is still ahead: a prediction, not recorded.
    expect(saved.stations).toMatchObject({ MMCT: { name: 'Mumbai Central', lat: 18.97, lon: 72.82 }, BRC: { name: 'Vadodara Jn' } });
  });

  it('records a scheduled time that has passed even when the train is expected later', () => {
    const { stats, repository } = setup({ now: at('13:10') });
    stats.recordTrain(train());
    expect(repository.load().observations.find((o) => o.station === 'RTM')).toEqual(
      observation({ station: 'RTM', kind: 'arr', delayMinutes: 35, at: ms('13:35') }),
    );
  });

  it('ignores a train without a live reading', () => {
    const { stats } = setup();
    stats.recordTrain(train({ live: null }));
    expect(stats.size).toBe(0);
  });

  it('records a cancelled train as cancelled at its scheduled times', () => {
    const { stats, repository } = setup();
    stats.recordTrain(train({ live: live('cancelled') }));
    expect(repository.load().observations).toEqual([
      observation({ station: 'MMCT', kind: 'dep', cancelled: true, at: ms('10:00') }),
      observation({ station: 'BRC', kind: 'arr', cancelled: true, at: ms('11:00') }),
      observation({ station: 'BRC', kind: 'dep', cancelled: true, at: ms('11:05') }),
    ]);
  });

  it('records board rows with a delay or a cancellation', () => {
    const { stats, repository } = setup();
    stats.recordBoard(
      board([
        entry('12301', { scheduledDeparture: at('11:00'), expectedDeparture: at('11:20'), delayMinutes: 20 }),
        entry('12302', { state: 'cancelled', scheduledArrival: at('10:30'), scheduledDeparture: at('10:40') }),
        // Only a delay figure, no expected time.
        entry('12303', { scheduledArrival: at('11:30'), delayMinutes: 8 }),
        // Nothing known about its delay.
        entry('12304', { scheduledDeparture: at('11:45') }),
        // Hours ahead.
        entry('12305', { state: 'upcoming', scheduledDeparture: at('16:00'), expectedDeparture: at('16:00'), delayMinutes: 0 }),
      ]),
    );
    expect(repository.load().observations).toEqual([
      observation({ trainNumber: '12301', delayMinutes: 20, at: ms('11:20') }),
      observation({ trainNumber: '12302', kind: 'arr', cancelled: true, at: ms('10:30') }),
      observation({ trainNumber: '12302', kind: 'dep', cancelled: true, at: ms('10:40') }),
      observation({ trainNumber: '12303', kind: 'arr', delayMinutes: 8, at: ms('11:30') }),
    ]);
    expect(repository.load().stations).toEqual({ NDLS: { name: 'New Delhi', lat: null, lon: null } });
  });

  it('keeps the latest sighting of each arrival or departure, and reads a run or board at most once a minute', () => {
    const { stats, clock, repository } = setup();
    stats.recordTrain(train());
    const later = train();
    later.stops[1] = { ...later.stops[1]!, expectedDeparture: at('11:50') };
    stats.recordTrain(later);
    expect(repository.load().observations.find((o) => o.station === 'BRC' && o.kind === 'dep')?.delayMinutes).toBe(35);

    clock.advance(MINUTE);
    stats.recordTrain(later);
    const brc = repository.load().observations.filter((o) => o.station === 'BRC' && o.kind === 'dep');
    expect(brc).toEqual([observation({ station: 'BRC', kind: 'dep', delayMinutes: 45, at: ms('11:50') })]);
    expect(stats.size).toBe(3);

    // A board naming the same departure replaces it too.
    stats.recordBoard(board([entry('12951', { scheduledDeparture: at('11:05'), expectedDeparture: at('11:55') })], 'BRC', 'Vadodara Jn'));
    expect(stats.size).toBe(3);
    expect(repository.load().observations.find((o) => o.station === 'BRC' && o.kind === 'dep')?.delayMinutes).toBe(50);
  });

  it('keeps 36 hours and at most maxEntries, dropping the oldest', () => {
    const { stats } = seeded([observation({ at: ms('11:00') - 37 * HOUR }), observation({ trainNumber: '12952' })]);
    expect(stats.size).toBe(1);

    const small = setup({ maxEntries: 10 });
    const rows = Array.from({ length: 12 }, (_, index) =>
      entry(String(20000 + index), { scheduledDeparture: toIstIso(ms('09:00') + index * MINUTE), delayMinutes: 0 }),
    );
    small.stats.recordBoard(board(rows));
    expect(small.stats.size).toBeLessThanOrEqual(10);
    const kept = small.repository.load().observations.map((o) => o.trainNumber);
    expect(kept).toContain('20011');
    expect(kept).not.toContain('20000');
  });
});

describe('StationStatsService stats', () => {
  it('lists a station only with three or more observations in the window', () => {
    const { stats } = seeded([
      observation({ station: 'NDLS', trainNumber: '12001' }),
      observation({ station: 'NDLS', trainNumber: '12002' }),
      observation({ station: 'NDLS', trainNumber: '12003', kind: 'arr' }),
      observation({ station: 'MMCT', trainNumber: '12001' }),
      observation({ station: 'MMCT', trainNumber: '12002' }),
    ]);
    const result = stats.stats('3h', 'all');
    expect(StationStatsSchema.parse(result)).toEqual(result);
    expect(result).toEqual({
      window: '3h',
      region: 'all',
      generatedAt: NOW,
      stations: [
        {
          code: 'NDLS',
          name: 'New Delhi',
          region: 'north',
          lat: 28.64177,
          lon: 77.22027,
          departures: { count: 2, onTimePercent: 100, averageDelayMinutes: 0, cancelledPercent: 0 },
          arrivals: { count: 1, onTimePercent: 100, averageDelayMinutes: 0, cancelledPercent: 0 },
          severity: 'good',
        },
      ],
    });
  });

  it('counts the last 3 hours, or since midnight IST for today', () => {
    const list = [
      observation({ trainNumber: '12001', at: ms('08:30') }),
      observation({ trainNumber: '12002', at: ms('10:00') }),
      observation({ trainNumber: '12003', at: ms('11:00') }),
      observation({ trainNumber: '12004', at: ms('01:00') }),
      // Yesterday evening: in neither.
      observation({ trainNumber: '12005', date: '2026-12-09', at: ms('01:00') - 3 * HOUR }),
    ];
    const { stats } = seeded(list);
    expect(stats.stats('3h', 'all').stations).toEqual([]);
    expect(stats.stats('today', 'all').stations[0]?.departures?.count).toBe(4);

    const later = seeded([...list, observation({ trainNumber: '12006', at: ms('11:30') })]);
    expect(later.stats.stats('3h', 'all').stations[0]?.departures?.count).toBe(3);
  });

  it('works out on-time share, average delay and cancellations from trains that ran', () => {
    const { stats } = seeded([
      observation({ trainNumber: '12001', delayMinutes: 0 }),
      observation({ trainNumber: '12002', delayMinutes: 15 }),
      observation({ trainNumber: '12003', delayMinutes: 16 }),
      observation({ trainNumber: '12004', delayMinutes: 49 }),
      observation({ trainNumber: '12005', cancelled: true }),
    ]);
    expect(stats.stats('3h', 'all').stations[0]).toMatchObject({
      departures: { count: 5, onTimePercent: 50, averageDelayMinutes: 20, cancelledPercent: 20 },
      arrivals: null,
      severity: 'major',
    });
  });

  it('grades severity from the worse of arrivals and departures', () => {
    const summary = (averageDelayMinutes: number, onTimePercent: number, cancelledPercent = 0) => ({
      count: 10,
      averageDelayMinutes,
      onTimePercent,
      cancelledPercent,
    });
    expect(severityOf(summary(19, 75))).toBe('good');
    expect(severityOf(summary(20, 90))).toBe('minor');
    expect(severityOf(summary(5, 74))).toBe('minor');
    expect(severityOf(summary(45, 90))).toBe('major');
    expect(severityOf(summary(5, 49))).toBe('major');
    expect(severityOf(summary(5, 90, 10))).toBe('major');
    expect(severityOf(null)).toBe('good');

    const { stats } = seeded([
      ...['12001', '12002', '12003'].map((trainNumber) => observation({ station: 'SBC', trainNumber, kind: 'dep', delayMinutes: 0 })),
      // Arrivals 0 and 40 min late: 20 min on average, half on time.
      observation({ station: 'SBC', trainNumber: '12001', kind: 'arr', delayMinutes: 0 }),
      observation({ station: 'SBC', trainNumber: '12002', kind: 'arr', delayMinutes: 40 }),
      ...['12001', '12002', '12003', '12004'].map((trainNumber) => observation({ station: 'MAS', trainNumber, delayMinutes: 0 })),
      ...['12001', '12002', '12003'].map((trainNumber) => observation({ station: 'HWH', trainNumber, delayMinutes: 60 })),
    ]);
    // Worst first, then by number of observations.
    expect(stats.stats('3h', 'all').stations.map((station) => [station.code, station.severity])).toEqual([
      ['HWH', 'major'],
      ['SBC', 'minor'],
      ['MAS', 'good'],
    ]);
  });

  it('filters by region, from the table or else the coordinates', () => {
    const repository = new MemoryStationStatsRepository();
    const three = (station: string) => ['12001', '12002', '12003'].map((trainNumber) => observation({ station, trainNumber }));
    repository.save({
      observations: [...three('NDLS'), ...three('SBC'), ...three('XYZ'), ...three('QQQ')],
      // XYZ is not in the table but its coordinates are in Assam; QQQ has none.
      stations: { XYZ: { name: 'Somewhere Halt', lat: 26.5, lon: 92.0 }, QQQ: { name: 'Nowhere Road', lat: null, lon: null } },
    });
    const { stats } = setup({ repository });
    const codes = (region: Parameters<typeof stats.stats>[1]) => stats.stats('3h', region).stations.map((station) => station.code).sort();
    expect(codes('all')).toEqual(['NDLS', 'QQQ', 'SBC', 'XYZ']);
    expect(codes('north')).toEqual(['NDLS']);
    expect(codes('south')).toEqual(['SBC']);
    expect(codes('northeast')).toEqual(['XYZ']);
    expect(codes('west')).toEqual([]);
    const all = stats.stats('3h', 'all').stations;
    expect(all.find((station) => station.code === 'XYZ')).toMatchObject({ name: 'Somewhere Halt', region: 'northeast', lat: 26.5, lon: 92 });
    expect(all.find((station) => station.code === 'QQQ')).toMatchObject({ name: 'Nowhere Road', region: null });
  });
});

describe('regions', () => {
  it('places the big stations by table and the rest roughly by coordinates', () => {
    expect([knownRegion('ndls'), knownRegion('MMCT'), knownRegion('BPL'), knownRegion('HWH'), knownRegion('GHY'), knownRegion('MAS')]).toEqual([
      'north',
      'west',
      'central',
      'east',
      'northeast',
      'south',
    ]);
    expect(knownRegion('XYZ')).toBeNull();
    expect(regionFromCoordinates(28.6, 77.2)).toBe('north'); // Delhi
    expect(regionFromCoordinates(26.9, 75.8)).toBe('north'); // Jaipur
    expect(regionFromCoordinates(19.0, 72.8)).toBe('west'); // Mumbai
    expect(regionFromCoordinates(23.0, 72.6)).toBe('west'); // Ahmedabad
    expect(regionFromCoordinates(21.1, 79.1)).toBe('central'); // Nagpur
    expect(regionFromCoordinates(22.6, 88.3)).toBe('east'); // Howrah
    expect(regionFromCoordinates(20.3, 85.8)).toBe('east'); // Bhubaneswar
    expect(regionFromCoordinates(26.2, 91.7)).toBe('northeast'); // Guwahati
    expect(regionFromCoordinates(13.0, 77.6)).toBe('south'); // Bengaluru
    expect(regionFromCoordinates(17.4, 78.5)).toBe('south'); // Hyderabad
    expect(regionOf('ZZZ', null, null)).toBeNull();
  });
});

describe('StationStatsService persistence', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-stats-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('survives a restart through the JSON file', () => {
    const file = join(dir, 'station-stats.json');
    const clock = new TestClock(NOW);
    const before = new StationStatsService({ repository: new JsonFileStationStatsRepository(file), clock, persistDelayMs: 0 });
    before.recordTrain(train());
    before.recordBoard(board([entry('12301', { scheduledDeparture: at('11:00'), expectedDeparture: at('11:20') })]));
    expect(JSON.parse(readFileSync(file, 'utf8')).observations).toHaveLength(4);

    const after = new StationStatsService({ repository: new JsonFileStationStatsRepository(file), clock, persistDelayMs: 0 });
    expect(after.size).toBe(4);
    expect(after.stats('3h', 'all')).toEqual(before.stats('3h', 'all'));
  });

  it('writes after a delay, at once on close, and starts empty from a damaged file', () => {
    vi.useFakeTimers();
    try {
      const file = join(dir, 'station-stats.json');
      const clock = new TestClock(NOW);
      const stats = new StationStatsService({ repository: new JsonFileStationStatsRepository(file), clock, persistDelayMs: MINUTE });
      stats.recordTrain(train());
      expect(() => readFileSync(file)).toThrow();
      vi.advanceTimersByTime(MINUTE);
      expect(JSON.parse(readFileSync(file, 'utf8')).observations).toHaveLength(3);

      clock.advance(MINUTE);
      stats.recordBoard(board([entry('12301', { scheduledDeparture: at('11:00'), expectedDeparture: at('11:20') })]));
      stats.close();
      expect(JSON.parse(readFileSync(file, 'utf8')).observations).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
    const damaged = join(dir, 'damaged.json');
    writeFileSync(damaged, 'not json');
    expect(new StationStatsService({ repository: new JsonFileStationStatsRepository(damaged), clock: new TestClock(NOW) }).size).toBe(0);
    writeFileSync(damaged, JSON.stringify({ observations: [observation(), { station: 'bad' }, 'junk'], stations: { NDLS: { name: 'New Delhi', lat: null, lon: null }, bad: 1 } }));
    expect(new JsonFileStationStatsRepository(damaged).load()).toEqual({
      observations: [observation()],
      stations: { NDLS: { name: 'New Delhi', lat: null, lon: null } },
    });
  });
});

describe('RailService feeding the stats', () => {
  /** Mumbai Central 10:00, Vadodara 11:00 to 11:05, Ratlam 13:00. */
  const timetable: Timetable = {
    number: '12951',
    name: 'Mumbai Rajdhani',
    from: { code: 'MMCT', name: 'Mumbai Central' },
    to: { code: 'RTM', name: 'Ratlam Jn' },
    distanceKm: null,
    durationMinutes: 180,
    stops: [
      { code: 'MMCT', name: 'Mumbai Central', lat: null, lon: null, distanceKm: null, arrivalOffsetMinutes: null, departureOffsetMinutes: 600, platform: null },
      { code: 'BRC', name: 'Vadodara Jn', lat: null, lon: null, distanceKm: null, arrivalOffsetMinutes: 660, departureOffsetMinutes: 665, platform: null },
      { code: 'RTM', name: 'Ratlam Jn', lat: null, lon: null, distanceKm: null, arrivalOffsetMinutes: 780, departureOffsetMinutes: null, platform: null },
    ],
    formation: [],
  };
  const reading: LiveSnapshot = {
    startDate: '2026-12-10',
    status: 'running',
    lat: null,
    lon: null,
    speedKmh: null,
    delayMinutes: 20,
    lastStationCode: 'BRC',
    nextStationCode: 'RTM',
    description: null,
    updatedAt: null,
    stops: [
      { code: 'MMCT', state: 'departed', expectedArrival: null, expectedDeparture: at('10:00'), delayMinutes: 0, platform: null },
      { code: 'BRC', state: 'departed', expectedArrival: at('11:15'), expectedDeparture: at('11:25'), delayMinutes: 20, platform: null },
      { code: 'RTM', state: 'upcoming', expectedArrival: null, expectedDeparture: null, delayMinutes: 20, platform: null },
    ],
  };

  it('hands over trains with a live reading and every board, without any request of its own', async () => {
    const clock = new TestClock(NOW);
    const provider = {
      name: 'irctcdev' as const,
      searchTrains: vi.fn(async () => []),
      searchStations: vi.fn(async () => []),
      getTimetable: vi.fn(async () => timetable),
      getRouteGeometry: vi.fn(async (): Promise<[number, number][]> => []),
      getLiveStatus: vi.fn(async (): Promise<LiveSnapshot | null> => reading),
      getFormation: vi.fn(async () => []),
      getPnrStatus: vi.fn(async () => {
        throw new Error('unused');
      }),
      getPnrPrediction: vi.fn(async () => null),
      getStationBoard: vi.fn(async () =>
        board([entry('12301', { scheduledDeparture: at('11:00'), expectedDeparture: at('11:20') })], 'NDLS'),
      ),
      getTrainsBetween: vi.fn(async () => []),
      getPunctuality: vi.fn(async () => ({ averageDelayMinutes: 0, onTimePercent: 100, stations: [], recentRuns: [] })),
      getDisruptions: vi.fn(async () => []),
    } satisfies RailProvider;
    const stats = new StationStatsService({ repository: new MemoryStationStatsRepository(), clock, persistDelayMs: 0 });
    const rail = new RailService({ provider, cache: new MemoryCache({ clock }), clock, observer: stats });

    await rail.getTrain('12951', '2026-12-10');
    await rail.getStationBoard('NDLS', 'departures', 4);
    const calls = () => Object.values(provider).filter((value) => typeof value === 'function').reduce((sum, fn) => sum + (fn as any).mock.calls.length, 0);
    const before = calls();
    const result = stats.stats('3h', 'all');
    expect(calls()).toBe(before);
    expect(stats.size).toBe(4);
    expect(result.stations).toEqual([]); // one or two observations per station: under the minimum

    // An observer that throws never breaks the answer.
    const failing = new RailService({
      provider,
      cache: new MemoryCache({ clock }),
      clock,
      observer: {
        recordTrain: () => {
          throw new Error('boom');
        },
        recordBoard: () => {
          throw new Error('boom');
        },
      },
    });
    await expect(failing.getTrain('12951', '2026-12-10')).resolves.toBeDefined();
    await expect(failing.getStationBoard('NDLS', 'arrivals', 2)).resolves.toBeDefined();
  });
});
