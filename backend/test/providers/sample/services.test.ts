import { describe, expect, it } from 'vitest';
import { TRAINS } from '../../../src/data/directory.js';
import { NotFoundError } from '../../../src/domain/errors.js';
import { SAMPLE_BOARDS, SAMPLE_CONNECTIONS, SAMPLE_TRAINS } from '../../../src/providers/sample/data.js';
import { SAMPLE_TRAIN_NUMBERS, SampleProvider } from '../../../src/providers/sample/SampleProvider.js';
import { SERVICE_TRAINS } from '../../../src/providers/sample/services.js';
import { MemoryCache } from '../../../src/services/cache.js';
import { RailService } from '../../../src/services/RailService.js';
import { TestClock } from '../../helpers.js';

function setup(now: string) {
  const clock = new TestClock(now);
  const provider = new SampleProvider(clock);
  const service = new RailService({ provider, cache: new MemoryCache({ clock }), clock });
  return { clock, provider, service };
}

/** Every train number the sample data shows anywhere a user can tap it. */
const NAMED = new Set<string>([
  ...TRAINS.map((train) => train.number),
  ...Object.values(SAMPLE_BOARDS).flatMap((board) => [...board.departures, ...board.arrivals].map((call) => call.trainNumber)),
  ...Object.values(SAMPLE_CONNECTIONS).flatMap((list) => list.map((connection) => connection.number)),
]);

describe('generated sample trains', () => {
  it('cover every train named on a board, in a between list or in the directory', () => {
    const missing = [...NAMED].filter((number) => !SAMPLE_TRAIN_NUMBERS.includes(number));
    expect(missing).toEqual([]);
  });

  it('do not replace the hand-written trains', () => {
    const written = SAMPLE_TRAINS.map((train) => train.number);
    expect(SERVICE_TRAINS.filter((train) => written.includes(train.number))).toEqual([]);
    expect(new Set(SERVICE_TRAINS.map((train) => train.number)).size).toBe(SERVICE_TRAINS.length);
  });

  it.each(SERVICE_TRAINS.map((train) => [train.number, train] as const))('%s has a sensible timetable', (_number, train) => {
    expect(train.stops.length).toBeGreaterThanOrEqual(3);
    expect(train.stops[0]).toMatchObject({ km: 0, minutes: 0 });
    for (let i = 1; i < train.stops.length; i += 1) {
      expect(train.stops[i]!.minutes).toBeGreaterThan(train.stops[i - 1]!.minutes);
      expect(train.stops[i]!.km).toBeGreaterThan(train.stops[i - 1]!.km);
    }
    // Between 35 and 130 km/h from end to end.
    const last = train.stops.at(-1)!;
    const speed = last.km / (last.minutes / 60);
    expect(speed).toBeGreaterThan(35);
    expect(speed).toBeLessThan(130);
    expect(train.formation.length).toBeGreaterThan(10);
    expect(train.punctuality.stationDelays).toHaveLength(train.stops.length);
    expect(train.punctuality.recentDelays.every((delay) => delay >= 0)).toBe(true);
  });

  it('gives the same details on every request', async () => {
    const first = await setup('2026-12-09T22:10:00+05:30').service.getTrain('12952');
    const second = await setup('2026-12-09T22:10:00+05:30').service.getTrain('12952');
    expect(second.data).toEqual(first.data);
  });

  describe('12952, daily from New Delhi at 16:55, 15 h 40 min', () => {
    it('is on the way in the evening, placed between two stops', async () => {
      const { data } = await setup('2026-12-09T22:10:00+05:30').service.getTrain('12952');
      expect(data).toMatchObject({
        number: '12952',
        name: 'Mumbai Rajdhani',
        date: '2026-12-09',
        from: { code: 'NDLS', name: 'New Delhi' },
        to: { code: 'MMCT', name: 'Mumbai Central' },
        durationMinutes: 940,
      });
      expect(data.stops[0]?.scheduledDeparture).toBe('2026-12-09T16:55:00+05:30');
      expect(data.stops.at(-1)?.scheduledArrival).toBe('2026-12-10T08:35:00+05:30');
      expect(data.live).toMatchObject({ status: 'running', lastStationCode: 'KOTA', nextStationCode: 'RTM' });
      expect(data.live?.description).toBe('Between Kota Jn and Ratlam Jn');

      const kota = data.stops.find((stop) => stop.code === 'KOTA')!;
      const ratlam = data.stops.find((stop) => stop.code === 'RTM')!;
      const within = (value: number, a: number, b: number): boolean => value >= Math.min(a, b) && value <= Math.max(a, b);
      expect(within(data.live!.lat!, kota.lat!, ratlam.lat!)).toBe(true);
      expect(within(data.live!.lon!, kota.lon!, ratlam.lon!)).toBe(true);
      expect(data.live!.speedKmh).toBeGreaterThan(40);
      expect(data.stops.filter((stop) => stop.status === 'next').map((stop) => stop.code)).toEqual(['RTM']);
    });

    it('is still yesterday\'s run after midnight', async () => {
      const { data } = await setup('2026-12-10T03:00:00+05:30').service.getTrain('12952');
      expect(data.date).toBe('2026-12-09');
      expect(data.live?.status).toBe('running');
    });

    it('shows today\'s run once the last one has arrived', async () => {
      const { data } = await setup('2026-12-10T12:00:00+05:30').service.getTrain('12952');
      expect(data.date).toBe('2026-12-10');
      // Departure is hours away: no live reading yet, the stops follow the timetable.
      expect(data.live).toBeNull();
      expect(data.stops[0]).toMatchObject({ scheduledDeparture: '2026-12-10T16:55:00+05:30', status: 'next' });
    });

    it('keeps its clock time on any other date, without live data', async () => {
      const { data } = await setup('2026-12-09T22:10:00+05:30').service.getTrain('12952', '2026-12-20');
      expect(data.date).toBe('2026-12-20');
      expect(data.live).toBeNull();
      expect(data.stops[0]?.scheduledDeparture).toBe('2026-12-20T16:55:00+05:30');
    });

    it('has punctuality figures that match the between list', async () => {
      const { service } = setup('2026-12-09T22:10:00+05:30');
      const punctuality = await service.getPunctuality('12952');
      const listed = SAMPLE_CONNECTIONS['NDLS-MMCT']!.find((connection) => connection.number === '12952')!;
      expect(punctuality.data.averageDelayMinutes).toBe(listed.averageDelayMinutes);
      expect(punctuality.data.stations.map((station) => station.code)).toEqual(['NDLS', 'KOTA', 'RTM', 'BRC', 'ST', 'MMCT']);
      expect(punctuality.data.recentRuns).toHaveLength(7);
    });
  });

  it('a train longer than a day shows the latest run that is on the way', async () => {
    // 12627 leaves Bengaluru at 19:20 and takes 40 hours, so two runs overlap in the evening.
    const { data } = await setup('2026-12-09T22:10:00+05:30').service.getTrain('12627');
    expect(data.date).toBe('2026-12-09');
    expect(data.live?.status).toBe('running');
    expect(data.stops.at(-1)?.day).toBe(3);
  });

  it('still answers not found for a train nobody named', async () => {
    const { provider } = setup('2026-12-09T22:10:00+05:30');
    await expect(provider.getTimetable('99999')).rejects.toBeInstanceOf(NotFoundError);
  });
});
