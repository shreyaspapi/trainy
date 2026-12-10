import { describe, expect, it, vi } from 'vitest';
import type { PnrStatus } from '../../src/domain/contract.js';
import type { LiveSnapshot, LiveStopUpdate, Timetable } from '../../src/domain/model.js';
import type { RailProvider } from '../../src/providers/RailProvider.js';
import { DisabledPushSender, type Push, type PushResult, type PushSender } from '../../src/push/ApnsSender.js';
import { ContentStateSchema, type PushPrefs } from '../../src/push/model.js';
import { memoryPushRepository, type PushRepository } from '../../src/push/PushRepository.js';
import { PushService, type DeviceInput } from '../../src/push/PushService.js';
import { PushWatcher } from '../../src/push/PushWatcher.js';
import { MemoryCache } from '../../src/services/cache.js';
import { RailService } from '../../src/services/RailService.js';
import { HOUR, MINUTE, TestClock, spyLogger } from '../helpers.js';

/** Leaves Mumbai Central 17:00 (platform 5), Kota 03:15 to 03:25 (919 km), New Delhi 08:32 next day (1386 km, platform 3). */
const timetable: Timetable = {
  number: '12951',
  name: 'Mumbai Rajdhani',
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'NDLS', name: 'New Delhi' },
  distanceKm: 1386,
  durationMinutes: 932,
  stops: [
    { code: 'MMCT', name: 'Mumbai Central', lat: 18.97, lon: 72.82, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 1020, platform: null },
    { code: 'KOTA', name: 'Kota Jn', lat: 25.18, lon: 75.85, distanceKm: 919, arrivalOffsetMinutes: 1635, departureOffsetMinutes: 1645, platform: null },
    { code: 'NDLS', name: 'New Delhi', lat: 28.64, lon: 77.22, distanceKm: 1386, arrivalOffsetMinutes: 1952, departureOffsetMinutes: null, platform: '3' },
  ],
  formation: ['ENG', 'A1', 'B1'],
};

const DATE = '2026-12-09';
const at = (iso: string): string => `${iso}+05:30`;
const unix = (iso: string): number => Date.parse(at(iso)) / 1000;
const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);
const TOKEN_C = 'c'.repeat(64);
const ACTIVITY = 'd'.repeat(80);
const trip = { trainNumber: '12951', date: DATE, fromCode: 'MMCT', toCode: 'NDLS' };
const ALL: PushPrefs = { platform: true, delays: true, chart: true, arrival: true };

const stop = (code: string, state: LiveStopUpdate['state'], fields: Partial<LiveStopUpdate> = {}): LiveStopUpdate => ({
  code,
  state,
  expectedArrival: null,
  expectedDeparture: null,
  delayMinutes: null,
  platform: null,
  ...fields,
});

/** Not yet left Mumbai Central; `platform` there as given. */
const notStarted = (platform: string | null, delayMinutes = 0): LiveSnapshot => ({
  startDate: DATE,
  status: 'not_started',
  lat: null,
  lon: null,
  speedKmh: null,
  delayMinutes,
  lastStationCode: null,
  nextStationCode: 'MMCT',
  description: null,
  updatedAt: null,
  stops: [stop('MMCT', 'upcoming', { platform, delayMinutes }), stop('KOTA', 'upcoming'), stop('NDLS', 'upcoming')],
});

/** Left Mumbai Central on time, heading for Kota `delay` minutes late. */
const running = (delayMinutes: number, overrides: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  startDate: DATE,
  status: 'running',
  lat: null,
  lon: null,
  speedKmh: null,
  delayMinutes,
  lastStationCode: 'MMCT',
  nextStationCode: 'KOTA',
  description: null,
  updatedAt: null,
  stops: [
    stop('MMCT', 'departed', { expectedDeparture: at('2026-12-09T17:00:00'), delayMinutes: 0, platform: '5' }),
    stop('KOTA', 'upcoming', { delayMinutes }),
    stop('NDLS', 'upcoming'),
  ],
  ...overrides,
});

const pnrStatus = (chartPrepared: boolean): PnrStatus => ({
  pnr: '8524631907',
  trainNumber: '12951',
  trainName: 'Mumbai Rajdhani',
  date: DATE,
  from: { code: 'MMCT', name: 'Mumbai Central' },
  to: { code: 'NDLS', name: 'New Delhi' },
  boarding: { code: 'MMCT', name: 'Mumbai Central' },
  classCode: '3A',
  className: 'AC 3 Tier',
  chartPrepared,
  fare: 3085,
  passengers: [{ index: 1, bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'B4', berth: 23, berthType: 'Side Lower', confirmed: true }],
  confirmationChance: null,
});

class FakeSender implements PushSender {
  readonly enabled = true;
  readonly sent: Push[] = [];
  respond: (push: Push) => PushResult = () => ({ ok: true });
  async send(push: Push): Promise<PushResult> {
    this.sent.push(push);
    return this.respond(push);
  }
  close(): void {}
  bodies(): string[] {
    return this.sent.filter((push) => push.pushType === 'alert').map((push) => (push.payload as any).aps.alert.body);
  }
  clear(): void {
    this.sent.length = 0;
  }
}

interface Setup {
  now?: string;
  sender?: PushSender;
  repository?: PushRepository;
  live?: LiveSnapshot | null;
}

function setup(options: Setup = {}) {
  const clock = new TestClock(at(options.now ?? '2026-12-09T16:00:00'));
  const state = { live: options.live ?? null, pnr: pnrStatus(false) };
  const provider = {
    name: 'irctcdev' as const,
    searchTrains: vi.fn(async () => []),
    searchStations: vi.fn(async () => []),
    getTimetable: vi.fn(async () => timetable),
    getRouteGeometry: vi.fn(async (): Promise<[number, number][]> => []),
    getLiveStatus: vi.fn(async (): Promise<LiveSnapshot | null> => state.live),
    getFormation: vi.fn(async () => []),
    getPnrStatus: vi.fn(async () => state.pnr),
    getPnrPrediction: vi.fn(async () => null),
    getStationBoard: vi.fn(async () => ({ station: { code: 'NDLS', name: 'New Delhi' }, entries: [] })),
    getTrainsBetween: vi.fn(async () => []),
    getPunctuality: vi.fn(async () => ({ averageDelayMinutes: 0, onTimePercent: 100, stations: [], recentRuns: [] })),
    getDisruptions: vi.fn(async () => []),
  } satisfies RailProvider;
  const rail = new RailService({ provider, cache: new MemoryCache({ clock }), clock });
  const repository = options.repository ?? memoryPushRepository();
  const push = new PushService({ repository, clock });
  const sender = options.sender ?? new FakeSender();
  const logger = spyLogger();
  const watcher = new PushWatcher({ rail, push, sender, clock, logger, topic: 'in.co.trainy.app' });
  const register = (token: string, input: Partial<DeviceInput> = {}) =>
    push.registerDevice(token, { environment: 'production', prefs: ALL, trips: [{ ...trip, pnr: null }], ...input });
  return { clock, state, provider, rail, repository, push, sender: sender as FakeSender, watcher, register, logger };
}

describe('PushWatcher alerts', () => {
  it('announces the platform at the boarding station once, and again when it changes', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
    expect(s.sender.sent[0]).toEqual({
      token: TOKEN_A,
      environment: 'production',
      pushType: 'alert',
      topic: 'in.co.trainy.app',
      priority: 10,
      payload: {
        aps: {
          alert: { title: '12951 Mumbai Rajdhani', body: 'Platform 5 at Mumbai Central' },
          sound: 'default',
          'thread-id': '12951-2026-12-09',
        },
        trip: { trainNumber: '12951', date: '2026-12-09' },
      },
    });

    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);

    s.state.live = notStarted('6');
    s.clock.advance(5 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Platform 5 at Mumbai Central', 'Platform changed to 6 at Mumbai Central']);
  });

  it('does not announce a platform before there is a live reading', async () => {
    const s = setup({ now: '2026-12-09T13:00:00' });
    s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
  });

  it('announces the platform at the destination once the journey is under way', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    s.register(TOKEN_A, { prefs: { ...ALL, delays: false } });
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Platform 3 at New Delhi']);
  });

  it('announces a delay of 15 min, then only moves of 15 min or more', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(10) });
    s.register(TOKEN_A, { prefs: { platform: false, delays: true, chart: false, arrival: false } });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    const step = async (delay: number) => {
      s.state.live = running(delay);
      s.clock.advance(15 * MINUTE);
      await s.watcher.tick();
    };
    await step(20);
    await step(20);
    await step(30);
    await step(40);
    await step(10);
    expect(s.sender.bodies()).toEqual([
      'Running 20 min late. Arrives New Delhi at 08:52.',
      'Running 40 min late. Arrives New Delhi at 09:12.',
      'Running 10 min late. Arrives New Delhi at 08:42.',
    ]);
  });

  it('announces a cancellation once and then stops watching the trip', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: { ...notStarted(null), status: 'cancelled' } });
    s.register(TOKEN_A);
    await s.watcher.tick();
    s.clock.advance(10 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Cancelled for the journey on 9 Dec.']);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified).toMatchObject({ cancelled: true, done: true });
  });

  it('announces the arrival about 15 minutes ahead, once', async () => {
    const s = setup({ now: '2026-12-10T07:30:00', live: running(0) });
    s.register(TOKEN_A, { prefs: { platform: false, delays: false, chart: false, arrival: true } });
    s.state.live = running(0, {
      lastStationCode: 'KOTA',
      nextStationCode: 'NDLS',
      stops: [stop('MMCT', 'departed'), stop('KOTA', 'departed', { expectedDeparture: at('2026-12-10T03:25:00') }), stop('NDLS', 'upcoming')],
    });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    s.clock.set(at('2026-12-10T08:19:00'));
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Arriving at New Delhi in about 13 min. Platform 3.']);
  });

  it('checks a PNR at most every 30 minutes in the 6 h before departure and announces the chart once', async () => {
    const s = setup({ now: '2026-12-09T10:30:00' });
    s.register(TOKEN_A, { prefs: { platform: false, delays: false, chart: true, arrival: false }, trips: [{ ...trip, pnr: '8524631907' }] });
    s.register(TOKEN_B, { prefs: { platform: false, delays: false, chart: true, arrival: false }, trips: [{ ...trip, pnr: '8524631907' }] });

    // More than 6 h before departure: no lookup.
    await s.watcher.tick();
    expect(s.provider.getPnrStatus).not.toHaveBeenCalled();

    s.clock.set(at('2026-12-09T11:30:00'));
    await s.watcher.tick();
    expect(s.provider.getPnrStatus).toHaveBeenCalledTimes(1);
    for (let minute = 0; minute < 29; minute += 1) {
      s.clock.advance(MINUTE);
      await s.watcher.tick();
    }
    expect(s.provider.getPnrStatus).toHaveBeenCalledTimes(1);

    s.state.pnr = pnrStatus(true);
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.provider.getPnrStatus).toHaveBeenCalledTimes(2);
    expect(s.sender.bodies()).toEqual(['Chart prepared. Coach B4, berth 23.', 'Chart prepared. Coach B4, berth 23.']);
    expect(s.sender.sent.map((push) => push.token).sort()).toEqual([TOKEN_A, TOKEN_B]);

    s.clock.advance(HOUR);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(2);
  });

  it('never looks up a PNR for a trip without the chart preference', async () => {
    const s = setup({ now: '2026-12-09T12:00:00' });
    s.state.pnr = pnrStatus(true);
    s.register(TOKEN_A, { prefs: { ...ALL, chart: false }, trips: [{ ...trip, pnr: '8524631907' }] });
    await s.watcher.tick();
    expect(s.provider.getPnrStatus).not.toHaveBeenCalled();
  });

  it('respects each preference', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5', 25) });
    s.register(TOKEN_A, { prefs: { platform: true, delays: false, chart: false, arrival: false } });
    s.register(TOKEN_B, { prefs: { platform: false, delays: true, chart: false, arrival: false } });
    s.register(TOKEN_C, { prefs: { platform: false, delays: false, chart: false, arrival: false } });
    await s.watcher.tick();
    const byToken = Object.fromEntries(s.sender.sent.map((push) => [push.token, (push.payload as any).aps.alert.body]));
    expect(byToken).toEqual({
      [TOKEN_A]: 'Platform 5 at Mumbai Central',
      [TOKEN_B]: 'Running 25 min late. Departs Mumbai Central at 17:25.',
    });
  });

  it('keeps what was sent across a restart and a re-registration', async () => {
    const repository = memoryPushRepository();
    const first = setup({ now: '2026-12-09T16:35:00', live: notStarted('5'), repository });
    first.register(TOKEN_A);
    await first.watcher.tick();
    expect(first.sender.sent).toHaveLength(1);

    // The app registers again (same trip) and the server restarts with an empty cache.
    first.register(TOKEN_A);
    const second = setup({ now: '2026-12-09T16:36:00', live: notStarted('5'), repository });
    await second.watcher.tick();
    expect(second.sender.sent).toEqual([]);
  });

  it('removes a device whose token APNs reports as gone (410)', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.sender.respond = () => ({ ok: false, status: 410, reason: 'Unregistered', unregistered: true });
    s.register(TOKEN_A);
    const stats = await s.watcher.tick();
    expect(s.repository.devices.get(TOKEN_A)).toBeNull();
    expect(stats).toMatchObject({ failed: 1, removed: 1 });
  });

  it('tries a push again after a network failure, but not after a permanent refusal', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.register(TOKEN_A);
    s.sender.respond = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    await s.watcher.tick();
    s.sender.respond = () => ({ ok: false, status: 400, reason: 'BadTopic', unregistered: false });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(2);
  });
});

describe('PushWatcher budget', () => {
  it('reads each run once per tick for every device and Live Activity on it, and the live status only when it is due', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    s.register(TOKEN_A);
    s.register(TOKEN_B);
    s.register(TOKEN_C, { trips: [{ ...trip, fromCode: 'KOTA', pnr: null }] });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'sandbox' });
    for (let minute = 0; minute < 15; minute += 1) {
      await s.watcher.tick();
      s.clock.advance(MINUTE);
    }
    // Kota is hours away, so a reading stays good for LIVE_REFRESH_MAX_SECONDS (15 min).
    expect(s.provider.getLiveStatus).toHaveBeenCalledTimes(1);
    expect(s.provider.getTimetable).toHaveBeenCalledTimes(1);
    expect(s.provider.getRouteGeometry).not.toHaveBeenCalled();
    expect(s.provider.getFormation).not.toHaveBeenCalled();
    await s.watcher.tick();
    expect(s.provider.getLiveStatus).toHaveBeenCalledTimes(2);
  });

  it('asks nothing for trips far from their watch window', async () => {
    const s = setup({ now: '2026-12-09T09:00:00' });
    // Today's run, but 8 h before departure: only the cached timetable is looked at.
    s.register(TOKEN_A);
    // Next week: nothing at all.
    s.register(TOKEN_B, { trips: [{ trainNumber: '12002', date: '2026-12-16', fromCode: 'NDLS', toCode: 'RKMP', pnr: '8524631907' }] });
    s.push.registerLiveActivity(ACTIVITY, { trainNumber: '12002', date: '2026-12-16', fromCode: 'NDLS', toCode: 'RKMP', environment: 'production' });
    for (let minute = 0; minute < 60; minute += 1) {
      await s.watcher.tick();
      s.clock.advance(MINUTE);
    }
    expect(s.provider.getTimetable).toHaveBeenCalledTimes(1);
    expect(s.provider.getTimetable).toHaveBeenCalledWith('12951');
    expect(s.provider.getLiveStatus).not.toHaveBeenCalled();
    expect(s.provider.getPnrStatus).not.toHaveBeenCalled();
    expect(s.sender.sent).toEqual([]);
  });

  it('stops watching once the journey is over', async () => {
    const s = setup({ now: '2026-12-10T10:00:00', live: running(0, { status: 'arrived' }) });
    s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified.done).toBe(true);
    const calls = s.provider.getTimetable.mock.calls.length;
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.provider.getTimetable.mock.calls.length).toBe(calls);
  });

  it('does nothing while pushes are disabled, and says so once', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), sender: new DisabledPushSender() });
    s.register(TOKEN_A);
    s.watcher.start();
    s.watcher.start();
    expect(await s.watcher.tick()).toEqual({ runs: 0, alerts: 0, liveActivityUpdates: 0, failed: 0, removed: 0 });
    s.watcher.stop();
    expect(s.provider.getTimetable).not.toHaveBeenCalled();
    expect(s.logger.info).toHaveBeenCalledTimes(1);
    expect(s.logger.lines()).toContain('push notifications disabled');
    expect(s.repository.devices.get(TOKEN_A)).not.toBeNull();
  });

  it('never logs tokens', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.register(TOKEN_A);
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect(s.logger.lines()).toContain('push tick');
    expect(s.logger.lines()).not.toContain(TOKEN_A);
    expect(s.logger.lines()).not.toContain(ACTIVITY);
  });
});

describe('PushWatcher Live Activities', () => {
  it('sends the content state in the exact shape the app decodes', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'sandbox' });
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
    const push = s.sender.sent[0]!;
    const now = unix('2026-12-09T22:10:00');
    expect(push).toEqual({
      token: ACTIVITY,
      environment: 'sandbox',
      pushType: 'liveactivity',
      topic: 'in.co.trainy.app.push-type.liveactivity',
      priority: 10,
      payload: {
        aps: {
          timestamp: now,
          event: 'update',
          'content-state': {
            status: 'running',
            delayMinutes: 20,
            nextStopName: 'Kota Jn',
            nextStopArrival: unix('2026-12-10T03:35:00'),
            destinationArrival: unix('2026-12-10T08:52:00'),
            platform: '3',
            progress: 0.324,
            updatedAt: now,
          },
          'stale-date': now + 30 * 60,
        },
      },
    });
    expect(Object.keys((push.payload as any).aps['content-state'])).toEqual([
      'status',
      'delayMinutes',
      'nextStopName',
      'nextStopArrival',
      'destinationArrival',
      'platform',
      'progress',
      'updatedAt',
    ]);
    ContentStateSchema.parse((push.payload as any).aps['content-state']);
  });

  it('updates only on a new reading that changes the content, at priority 5 for routine changes', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    // Same reading: nothing, however the projection moves.
    s.clock.advance(5 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);

    // A new reading with a small change.
    s.state.live = running(25);
    s.clock.advance(15 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(2);
    expect(s.sender.sent[1]).toMatchObject({ priority: 5 });
    expect((s.sender.sent[1]!.payload as any).aps['content-state']).toMatchObject({ delayMinutes: 25, updatedAt: unix('2026-12-09T22:30:00') });

    // A big delay change is important.
    s.state.live = running(45);
    s.clock.advance(15 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent[2]).toMatchObject({ priority: 10 });
  });

  it('ends at the destination with a dismissal date and forgets the activity', async () => {
    const s = setup({ now: '2026-12-10T08:40:00', live: running(0, { status: 'arrived' }) });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    const now = unix('2026-12-10T08:40:00');
    expect(s.sender.sent).toHaveLength(1);
    expect(s.sender.sent[0]!.priority).toBe(10);
    expect(s.sender.sent[0]!.payload).toEqual({
      aps: {
        timestamp: now,
        event: 'end',
        'content-state': {
          status: 'arrived',
          delayMinutes: 0,
          nextStopName: null,
          nextStopArrival: null,
          destinationArrival: unix('2026-12-10T08:32:00'),
          platform: '3',
          progress: 1,
          updatedAt: now,
        },
        'stale-date': now + 15 * 60,
        'dismissal-date': now + 15 * 60,
      },
    });
    expect(s.repository.liveActivities.get(ACTIVITY)).toBeNull();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
  });

  it('ends when the train is cancelled', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: { ...notStarted(null), status: 'cancelled' } });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect((s.sender.sent[0]!.payload as any).aps).toMatchObject({ event: 'end', 'content-state': { status: 'cancelled' } });
  });

  it('removes an activity whose token APNs reports as gone', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    s.sender.respond = () => ({ ok: false, status: 410, reason: 'ExpiredToken', unregistered: true });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect(s.repository.liveActivities.get(ACTIVITY)).toBeNull();
  });
});
