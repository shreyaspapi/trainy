import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PnrStatus } from '../../src/domain/contract.js';
import type { LiveSnapshot, LiveStopUpdate, Timetable } from '../../src/domain/model.js';
import type { RailProvider } from '../../src/providers/RailProvider.js';
import { DisabledPushSender, type Push, type PushResult, type PushSender } from '../../src/push/ApnsSender.js';
import { DisabledFcmSender, type FcmMessage, type FcmPushSender } from '../../src/push/FcmSender.js';
import { ContentStateSchema, type ApnsEnvironment, type PushPrefsInput } from '../../src/push/model.js';
import { memoryPushRepository, type PushRepository } from '../../src/push/PushRepository.js';
import { PushService, type DeviceInput, type FriendTripInput, type LiveActivityInput } from '../../src/push/PushService.js';
import { formatTemplate } from '../../src/push/journey.js';
import { EXPIRY_MS, PushWatcher } from '../../src/push/PushWatcher.js';
import { MemoryCache } from '../../src/services/cache.js';
import { RailService } from '../../src/services/RailService.js';
import { DAY, HOUR, MINUTE, TestClock, spyLogger } from '../helpers.js';
import { PUSH_CATALOG } from './pushCatalog.js';

/**
 * Every alert any test sends, as [template, values, English shown] per text:
 * checked after each test to be a catalog template that fills to exactly the
 * English (so apps with or without a translation show the right thing).
 */
const localizedTexts: Array<{ key: unknown; args: unknown; english: unknown }> = [];

afterEach(() => {
  const texts = localizedTexts.splice(0);
  for (const { key, args, english } of texts) {
    expect(typeof key, String(english)).toBe('string');
    expect(PUSH_CATALOG.has(key as string), String(key)).toBe(true);
    expect(Array.isArray(args) && args.every((arg) => typeof arg === 'string'), String(key)).toBe(true);
    expect(formatTemplate(key as string, args as string[])).toBe(english);
  }
});

function recordApns(push: Push): void {
  const alert = (push.payload as any).aps?.alert;
  if (!alert) return;
  if (typeof alert.body === 'object') {
    // A Live Activity's alert: the template in place of the text.
    localizedTexts.push({ key: alert.body['loc-key'], args: alert.body['loc-args'], english: formatTemplate(alert.body['loc-key'], alert.body['loc-args']) });
    return;
  }
  localizedTexts.push({ key: alert['loc-key'], args: alert['loc-args'], english: alert.body });
  if ('title-loc-key' in alert) localizedTexts.push({ key: alert['title-loc-key'], args: alert['title-loc-args'], english: alert.title });
}

function recordFcm(message: FcmMessage): void {
  const data = message.data;
  if (data.kind === 'live' || data.kind === 'check') return;
  localizedTexts.push({ key: data.bodyKey, args: JSON.parse(data.bodyArgs ?? 'null'), english: data.body });
  if (data.titleKey !== undefined) localizedTexts.push({ key: data.titleKey, args: JSON.parse(data.titleArgs ?? 'null'), english: data.title });
}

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
const ALL: PushPrefsInput = { platform: true, delays: true, chart: true, arrival: true };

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
  /** Alerts and Live Activity pushes. */
  readonly sent: Push[] = [];
  /** The silent pushes that check a new device token. */
  readonly checks: Push[] = [];
  respond: (push: Push) => PushResult | Promise<PushResult> = () => ({ ok: true });
  check: (push: Push) => PushResult = () => ({ ok: true });
  async send(push: Push): Promise<PushResult> {
    if (push.pushType === 'background') {
      this.checks.push(push);
      return this.check(push);
    }
    this.sent.push(push);
    recordApns(push);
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

/** FCM as seen by the server: data messages are recorded, `validate_only` checks apart. */
class FakeFcm implements FcmPushSender {
  readonly enabled = true;
  readonly sent: FcmMessage[] = [];
  readonly checks: FcmMessage[] = [];
  respond: (message: FcmMessage) => PushResult = () => ({ ok: true });
  check: (message: FcmMessage) => PushResult = () => ({ ok: true });
  async send(message: FcmMessage): Promise<PushResult> {
    if (message.validateOnly) {
      this.checks.push(message);
      return this.check(message);
    }
    this.sent.push(message);
    recordFcm(message);
    return this.respond(message);
  }
  close(): void {}
}

interface Setup {
  now?: string;
  sender?: PushSender;
  fcm?: FcmPushSender;
  repository?: PushRepository;
  live?: LiveSnapshot | null;
  maxRuns?: number;
}

/** Quiet device registrations (no alerts) that Live Activities in these tests belong to. */
const QUIET_DEVICE: Record<ApnsEnvironment, string> = { production: 'e'.repeat(64), sandbox: 'f'.repeat(64) };
const NONE: PushPrefsInput = { platform: false, delays: false, chart: false, arrival: false };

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
  const sender = options.sender ?? new FakeSender();
  const fcm = options.fcm ?? new DisabledFcmSender();
  const push = new PushService({ repository, clock, sender, fcm, topic: 'in.co.trainy.app' });
  const logger = spyLogger();
  const watcher = new PushWatcher({ rail, push, sender, fcm, clock, logger, topic: 'in.co.trainy.app', maxRuns: options.maxRuns });
  const register = (token: string, input: Partial<DeviceInput> = {}) =>
    push.registerDevice(token, { environment: 'production', prefs: ALL, trips: [{ ...trip, pnr: null }], ...input });
  /** A Live Activity, tied to a quiet device registered in its environment. */
  const activity = async (token: string, input: Omit<LiveActivityInput, 'deviceToken'> & { deviceToken?: string }) => {
    const deviceToken = input.deviceToken ?? QUIET_DEVICE[input.environment];
    if (!repository.devices.get(deviceToken)) await register(deviceToken, { environment: input.environment, prefs: NONE, trips: [] });
    push.registerLiveActivity(token, { ...input, deviceToken });
  };
  /** An Android device (FCM token), registered like an iOS one but with `platform: "android"`. */
  const registerAndroid = (token: string, input: Partial<DeviceInput> = {}) =>
    push.registerDevice(token, { platform: 'android', environment: 'production', prefs: ALL, trips: [{ ...trip, pnr: null }], ...input });
  return { clock, state, provider, rail, repository, push, sender: sender as FakeSender, fcm: fcm as FakeFcm, watcher, register, registerAndroid, activity, logger };
}

describe('PushWatcher alerts', () => {
  it('announces the platform at the boarding station once, and again when it changes', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    await s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
    expect(s.sender.sent[0]).toEqual({
      token: TOKEN_A,
      environment: 'production',
      pushType: 'alert',
      topic: 'in.co.trainy.app',
      priority: 10,
      expiresAt: Date.parse(at('2026-12-09T17:35:00')),
      collapseId: expect.stringMatching(/^[0-9a-f]{32}$/),
      payload: {
        aps: {
          alert: {
            title: '12951 Mumbai Rajdhani',
            body: 'Platform 5 at Mumbai Central',
            'loc-key': 'Platform %@ at %@',
            'loc-args': ['5', 'Mumbai Central'],
          },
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
    // The new platform takes the old one's place on the phone.
    expect(s.sender.sent[1]!.collapseId).toBe(s.sender.sent[0]!.collapseId);
  });

  it('does not announce a platform before there is a live reading', async () => {
    const s = setup({ now: '2026-12-09T13:00:00' });
    await s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
  });

  it('announces the platform at the destination once the journey is under way', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    await s.register(TOKEN_A, { prefs: { ...ALL, delays: false } });
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Platform 3 at New Delhi']);
  });

  it('announces a delay of 15 min, then only moves of 15 min or more', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(10) });
    await s.register(TOKEN_A, { prefs: { platform: false, delays: true, chart: false, arrival: false } });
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
    await s.register(TOKEN_A);
    await s.watcher.tick();
    s.clock.advance(10 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Cancelled for the journey on 9 Dec.']);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified).toMatchObject({ cancelled: true, done: true });
  });

  it('announces the arrival about 15 minutes ahead, once', async () => {
    const s = setup({ now: '2026-12-10T07:30:00', live: running(0) });
    await s.register(TOKEN_A, { prefs: { platform: false, delays: false, chart: false, arrival: true } });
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
    await s.register(TOKEN_A, { prefs: { platform: false, delays: false, chart: true, arrival: false }, trips: [{ ...trip, pnr: '8524631907' }] });
    await s.register(TOKEN_B, { prefs: { platform: false, delays: false, chart: true, arrival: false }, trips: [{ ...trip, pnr: '8524631907' }] });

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
    await s.register(TOKEN_A, { prefs: { ...ALL, chart: false }, trips: [{ ...trip, pnr: '8524631907' }] });
    await s.watcher.tick();
    expect(s.provider.getPnrStatus).not.toHaveBeenCalled();
  });

  it('respects each preference', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5', 25) });
    await s.register(TOKEN_A, { prefs: { platform: true, delays: false, chart: false, arrival: false } });
    await s.register(TOKEN_B, { prefs: { platform: false, delays: true, chart: false, arrival: false } });
    await s.register(TOKEN_C, { prefs: { platform: false, delays: false, chart: false, arrival: false } });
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
    await first.register(TOKEN_A);
    await first.watcher.tick();
    expect(first.sender.sent).toHaveLength(1);

    // The app registers again (same trip) and the server restarts with an empty cache.
    await first.register(TOKEN_A);
    const second = setup({ now: '2026-12-09T16:36:00', live: notStarted('5'), repository });
    await second.watcher.tick();
    expect(second.sender.sent).toEqual([]);
  });

  it('removes a device whose token APNs reports as gone (410)', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.sender.respond = () => ({ ok: false, status: 410, reason: 'Unregistered', unregistered: true });
    await s.register(TOKEN_A);
    const stats = await s.watcher.tick();
    expect(s.repository.devices.get(TOKEN_A)).toBeNull();
    expect(stats).toMatchObject({ failed: 1, removed: 1 });
  });

  it('tries a push again after a network failure, but not after a permanent refusal', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    await s.register(TOKEN_A);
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

describe('PushWatcher when sending fails', () => {
  it('keeps an alert that failed because our own key was refused, and logs why', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    await s.register(TOKEN_A);
    s.sender.respond = () => ({ ok: false, status: 403, reason: 'InvalidProviderToken', unregistered: false });
    expect(await s.watcher.tick()).toMatchObject({ alerts: 0, failed: 1, failures: { InvalidProviderToken: 1 } });
    expect(s.logger.warn).toHaveBeenCalledWith(expect.objectContaining({ failures: { InvalidProviderToken: 1 } }), 'push tick');
    s.sender.respond = () => ({ ok: true });
    s.clock.advance(MINUTE);
    expect(await s.watcher.tick()).toMatchObject({ alerts: 1, failed: 0 });
  });
});

describe('PushWatcher budget', () => {
  it('reads each run once per tick for every device and Live Activity on it, and the live status only when it is due', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    await s.register(TOKEN_A);
    await s.register(TOKEN_B);
    await s.register(TOKEN_C, { trips: [{ ...trip, fromCode: 'KOTA', pnr: null }] });
    await s.activity(ACTIVITY, { ...trip, environment: 'sandbox' });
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
    await s.register(TOKEN_A);
    // Next week: nothing at all.
    await s.register(TOKEN_B, { trips: [{ trainNumber: '12002', date: '2026-12-16', fromCode: 'NDLS', toCode: 'RKMP', pnr: '8524631907' }] });
    await s.activity(ACTIVITY, { trainNumber: '12002', date: '2026-12-16', fromCode: 'NDLS', toCode: 'RKMP', environment: 'production' });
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
    await s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified.done).toBe(true);
    const calls = s.provider.getTimetable.mock.calls.length;
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.provider.getTimetable.mock.calls.length).toBe(calls);
  });

  it('does nothing while pushes are disabled, and says so once', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), sender: new DisabledPushSender() });
    await s.register(TOKEN_A);
    s.watcher.start();
    s.watcher.start();
    expect(await s.watcher.tick()).toEqual({ runs: 0, alerts: 0, liveActivityUpdates: 0, liveActivityStarts: 0, failed: 0, removed: 0, skippedRuns: 0, failures: {} });
    s.watcher.stop();
    expect(s.provider.getTimetable).not.toHaveBeenCalled();
    expect(s.logger.info).toHaveBeenCalledTimes(1);
    expect(s.logger.lines()).toContain('push notifications disabled');
    expect(s.repository.devices.get(TOKEN_A)).not.toBeNull();
  });

  it('never logs tokens', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    await s.register(TOKEN_A);
    await s.activity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect(s.logger.lines()).toContain('push tick');
    expect(s.logger.lines()).not.toContain(TOKEN_A);
    expect(s.logger.lines()).not.toContain(ACTIVITY);
  });
});

describe('PushWatcher Live Activities', () => {
  it('sends the content state in the exact shape the app decodes', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    await s.activity(ACTIVITY, { ...trip, environment: 'sandbox' });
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
      expiresAt: (now + 30 * 60) * 1000,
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
            originDeparture: unix('2026-12-09T17:00:00'),
            originDelayMinutes: 0,
            destinationDelayMinutes: 20,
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
      'originDeparture',
      'originDelayMinutes',
      'destinationDelayMinutes',
    ]);
    ContentStateSchema.parse((push.payload as any).aps['content-state']);
  });

  it('updates only on a new reading that changes the content, at priority 5 for routine changes', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    await s.activity(ACTIVITY, { ...trip, environment: 'production' });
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
    await s.activity(ACTIVITY, { ...trip, environment: 'production' });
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
          originDeparture: unix('2026-12-09T17:00:00'),
          originDelayMinutes: 0,
          destinationDelayMinutes: 0,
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
    await s.activity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect((s.sender.sent[0]!.payload as any).aps).toMatchObject({ event: 'end', 'content-state': { status: 'cancelled' } });
  });

  it('removes an activity whose token APNs reports as gone', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    s.sender.respond = () => ({ ok: false, status: 410, reason: 'ExpiredToken', unregistered: true });
    await s.activity(ACTIVITY, { ...trip, environment: 'production' });
    await s.watcher.tick();
    expect(s.repository.liveActivities.get(ACTIVITY)).toBeNull();
  });
});

describe('PushWatcher review fixes', () => {
  const cancelled = (): LiveSnapshot => ({ ...notStarted(null), status: 'cancelled' });
  const notifiedOf = (s: ReturnType<typeof setup>, token = TOKEN_A) => s.repository.devices.get(token)?.trips[0]?.notified;

  it('tries a cancellation notice again after a timeout, 429 or 5xx, and stops watching only once it is out', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: cancelled() });
    await s.register(TOKEN_A);
    s.sender.respond = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    await s.watcher.tick();
    expect(notifiedOf(s)).toMatchObject({ cancelled: false, done: false });

    s.sender.respond = () => ({ ok: false, status: 429, reason: 'TooManyRequests', unregistered: false });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    s.sender.respond = () => ({ ok: false, status: 503, reason: 'ServiceUnavailable', unregistered: false });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(notifiedOf(s)).toMatchObject({ cancelled: false, done: false });

    s.sender.respond = () => ({ ok: true });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(notifiedOf(s)).toMatchObject({ cancelled: true, done: true });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(Array.from({ length: 4 }, () => 'Cancelled for the journey on 9 Dec.'));
  });

  it('stops watching a cancelled trip after a permanent refusal, and at once without the delays preference', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: cancelled() });
    await s.register(TOKEN_A);
    await s.register(TOKEN_B, { prefs: { ...ALL, delays: false } });
    s.sender.respond = () => ({ ok: false, status: 400, reason: 'PayloadTooLarge', unregistered: false });
    await s.watcher.tick();
    expect(notifiedOf(s, TOKEN_A)).toMatchObject({ cancelled: true, done: true });
    expect(notifiedOf(s, TOKEN_B)).toMatchObject({ cancelled: false, done: true });
    expect(s.sender.sent).toHaveLength(1);
  });

  it('uses the device preference for every trip', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    const platformOnly: PushPrefsInput = { ...NONE, platform: true };
    await s.register(TOKEN_A, { prefs: platformOnly, trips: [{ ...trip, pnr: null }] });
    await s.register(TOKEN_B, { prefs: platformOnly, trips: [{ ...trip, pnr: null }] });
    await s.register(TOKEN_C, { prefs: NONE, trips: [{ ...trip, pnr: null }] });
    await s.watcher.tick();
    expect(s.sender.sent.map((push) => push.token).sort()).toEqual([TOKEN_A, TOKEN_B].sort());
    expect(s.sender.bodies()).toEqual(['Platform 5 at Mumbai Central', 'Platform 5 at Mumbai Central']);
  });

  it('removes expired registrations on its own timer, also with APNs off', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const s = setup({ now: '2026-12-09T16:00:00', sender: new DisabledPushSender() });
      await s.register(TOKEN_A);
      s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production', deviceToken: TOKEN_A });
      s.clock.advance(20 * DAY);
      await s.register(TOKEN_B);
      s.watcher.start();
      expect(s.repository.devices.size).toBe(2);
      // The Live Activity is over 2 days old: gone at start.
      expect(s.repository.liveActivities.size).toBe(0);

      s.clock.advance(11 * DAY);
      vi.advanceTimersByTime(EXPIRY_MS);
      expect(s.repository.devices.get(TOKEN_A)).toBeNull();
      expect(s.repository.devices.get(TOKEN_B)).not.toBeNull();
      expect(s.logger.lines()).toContain('push registrations expired');
      s.watcher.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not announce a chart for a booking replaced while its PNR was being looked up', async () => {
    const s = setup({ now: '2026-12-09T12:00:00' });
    s.state.pnr = pnrStatus(true);
    const chartOnly: PushPrefsInput = { ...NONE, chart: true };
    await s.register(TOKEN_A, { prefs: chartOnly, trips: [{ ...trip, pnr: '8524631907' }] });
    let release: (status: PnrStatus) => void = () => {};
    s.provider.getPnrStatus.mockImplementationOnce(() => new Promise<PnrStatus>((resolve) => (release = resolve)));

    const ticking = s.watcher.tick();
    await vi.waitFor(() => expect(s.provider.getPnrStatus).toHaveBeenCalledTimes(1));
    await s.register(TOKEN_A, { prefs: chartOnly, trips: [{ ...trip, pnr: '1234567890' }] });
    release(pnrStatus(true));
    await ticking;

    expect(s.sender.sent).toEqual([]);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]).toMatchObject({ pnr: '1234567890', notified: { chart: false } });
  });

  it('keeps the chart notice of a booking that replaced another while the old notice was being sent', async () => {
    const s = setup({ now: '2026-12-09T12:00:00' });
    s.state.pnr = pnrStatus(true);
    const chartOnly: PushPrefsInput = { ...NONE, chart: true };
    await s.register(TOKEN_A, { prefs: chartOnly, trips: [{ ...trip, pnr: '8524631907' }] });
    let release: (result: PushResult) => void = () => {};
    s.sender.respond = () => new Promise<PushResult>((resolve) => (release = resolve));

    const ticking = s.watcher.tick();
    await vi.waitFor(() => expect(s.sender.sent).toHaveLength(1));
    await s.register(TOKEN_A, { prefs: chartOnly, trips: [{ ...trip, pnr: '1234567890' }] });
    release({ ok: true });
    await ticking;
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]).toMatchObject({ pnr: '1234567890', notified: { chart: false } });

    // The new booking gets its own notice (5 h before departure, the run is read every 15 min).
    s.sender.respond = () => ({ ok: true });
    s.clock.advance(15 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(2);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified.chart).toBe(true);
  });
});

describe('PushWatcher trust and bounds', () => {
  it('checks a new device token with a silent push before watching it', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    await s.register(TOKEN_A);
    expect(s.sender.checks).toEqual([
      {
        token: TOKEN_A,
        environment: 'production',
        pushType: 'background',
        topic: 'in.co.trainy.app',
        priority: 5,
        payload: { aps: { 'content-available': 1 } },
      },
    ]);
    expect(s.repository.devices.get(TOKEN_A)?.validated).toBe(true);
    // Registering again (same environment) needs no second check; another environment does.
    await s.register(TOKEN_A);
    expect(s.sender.checks).toHaveLength(1);
    await s.register(TOKEN_A, { environment: 'sandbox' });
    expect(s.sender.checks).toHaveLength(2);
  });

  it.each([
    ['BadDeviceToken', 400],
    ['DeviceTokenNotForTopic', 400],
    ['Unregistered', 410],
  ])('refuses a token APNs answers %s for, and forgets any old registration of it', async (reason, status) => {
    const s = setup();
    await s.register(TOKEN_A, { environment: 'sandbox' });
    s.sender.check = () => ({ ok: false, status, reason, unregistered: reason !== 'DeviceTokenNotForTopic' });
    await expect(s.register(TOKEN_A)).rejects.toMatchObject({ code: 'bad_request' });
    await expect(s.register(TOKEN_B)).rejects.toMatchObject({ code: 'bad_request' });
    expect(s.repository.devices.size).toBe(0);
  });

  it('stores but does not watch a device APNs could not check, and checks it again later', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.sender.check = () => ({ ok: false, status: 503, reason: 'ServiceUnavailable', unregistered: false });
    await s.register(TOKEN_A);
    expect(s.repository.devices.get(TOKEN_A)?.validated).toBe(false);
    await s.watcher.tick();
    expect(s.provider.getTimetable).not.toHaveBeenCalled();
    expect(s.sender.checks).toHaveLength(2);

    // Within 15 min: not checked again.
    s.sender.check = () => ({ ok: true });
    s.clock.advance(10 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.checks).toHaveLength(2);
    expect(s.sender.sent).toEqual([]);

    s.clock.advance(6 * MINUTE);
    await s.watcher.tick();
    expect(s.sender.checks).toHaveLength(3);
    expect(s.repository.devices.get(TOKEN_A)?.validated).toBe(true);
    expect(s.sender.bodies()).toEqual(['Platform 5 at Mumbai Central']);
  });

  it('removes a stored device APNs later calls bad', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5') });
    s.sender.check = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    await s.register(TOKEN_A);
    s.sender.check = () => ({ ok: false, status: 400, reason: 'BadDeviceToken', unregistered: true });
    s.clock.advance(20 * MINUTE);
    const stats = await s.watcher.tick();
    expect(stats.removed).toBe(1);
    expect(s.repository.devices.get(TOKEN_A)).toBeNull();
  });

  it('does not check or watch anything with APNs off', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5'), sender: new DisabledPushSender() });
    await s.register(TOKEN_A);
    expect(s.repository.devices.get(TOKEN_A)?.validated).toBe(false);
  });

  it('watches a Live Activity only while its device is validated in the same environment', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20) });
    s.sender.check = () => ({ ok: false, status: 503, reason: 'ServiceUnavailable', unregistered: false });
    await s.register(TOKEN_A, { prefs: NONE, trips: [] });
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production', deviceToken: TOKEN_A });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
    expect(s.provider.getTimetable).not.toHaveBeenCalled();
    expect(() => s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'sandbox', deviceToken: TOKEN_A })).toThrow(/not registered/);
    expect(() => s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production', deviceToken: TOKEN_B })).toThrow(/not registered/);
  });

  it('looks at no more than maxRuns runs per tick, nearest dates first', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5'), maxRuns: 1 });
    await s.register(TOKEN_A, {
      trips: [
        { trainNumber: '12952', date: '2026-12-06', fromCode: 'MMCT', toCode: 'NDLS', pnr: null },
        { ...trip, pnr: null },
      ],
    });
    const stats = await s.watcher.tick();
    expect(stats.skippedRuns).toBe(1);
    expect(s.provider.getTimetable.mock.calls).toEqual([['12951']]);
    expect(s.logger.lines()).toContain('push watch capped');
  });

  it('does not count runs outside their watch window against maxRuns', async () => {
    // Today's run sorts first but its window opens hours from now; yesterday's is still open.
    const s = setup({ now: '2026-12-10T04:00:00', live: notStarted('5'), maxRuns: 1 });
    await s.register(TOKEN_A, {
      trips: [
        { ...trip, date: '2026-12-10', pnr: null },
        { ...trip, pnr: null },
      ],
    });
    const stats = await s.watcher.tick();
    expect(stats.runs).toBe(1);
    expect(stats.skippedRuns).toBe(0);
    expect(s.provider.getLiveStatus).toHaveBeenCalledTimes(1);
  });
});

describe('PushWatcher push-to-start', () => {
  const START = '9'.repeat(160);

  async function startSetup(now: string, live: LiveSnapshot | null = null) {
    const s = setup({ now, live });
    await s.register(TOKEN_A, { prefs: NONE, trips: [] });
    s.push.registerStartToken(START, { environment: 'production', deviceToken: TOKEN_A, trips: [trip] });
    return s;
  }

  it('starts the Live Activity 3 hours before departure, once, with attributes the app decodes', async () => {
    const s = await startSetup('2026-12-09T13:30:00');
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    s.clock.set(at('2026-12-09T14:01:00'));
    const stats = await s.watcher.tick();
    expect(stats.liveActivityStarts).toBe(1);
    expect(s.sender.sent).toHaveLength(1);
    const push = s.sender.sent[0]!;
    const now = unix('2026-12-09T14:01:00');
    expect(push).toMatchObject({
      token: START,
      environment: 'production',
      pushType: 'liveactivity',
      topic: 'in.co.trainy.app.push-type.liveactivity',
      priority: 10,
    });
    const aps = (push.payload as any).aps;
    expect(aps).toEqual({
      timestamp: now,
      event: 'start',
      'content-state': {
        status: 'upcoming',
        delayMinutes: 0,
        nextStopName: 'Mumbai Central',
        nextStopArrival: unix('2026-12-09T17:00:00'),
        destinationArrival: unix('2026-12-10T08:32:00'),
        platform: null,
        progress: 0,
        updatedAt: expect.any(Number),
        originDeparture: unix('2026-12-09T17:00:00'),
        originDelayMinutes: 0,
        destinationDelayMinutes: 0,
      },
      'attributes-type': 'TrainActivityAttributes',
      attributes: {
        trainNumber: '12951',
        trainName: 'Mumbai Rajdhani',
        date: DATE,
        fromCode: 'MMCT',
        toCode: 'NDLS',
        fromName: 'Mumbai Central',
        toName: 'New Delhi',
      },
      alert: {
        title: '12951 Mumbai Rajdhani',
        body: { 'loc-key': 'Leaves %@ at %@. Follow it live on your Lock Screen.', 'loc-args': ['Mumbai Central', '17:00'] },
      },
      'input-push-token': 1,
      'stale-date': now + 30 * 60,
    });
    // The keys of the Swift struct TrainActivityAttributes, in its order.
    expect(Object.keys(aps.attributes)).toEqual(['trainNumber', 'trainName', 'date', 'fromCode', 'toCode', 'fromName', 'toName']);
    ContentStateSchema.parse(aps['content-state']);
    expect(s.repository.startTokens.get(START)?.trips[0]?.started).toBe(true);

    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
    // Registering the same trips again does not start it a second time.
    s.push.registerStartToken(START, { environment: 'production', deviceToken: TOKEN_A, trips: [trip] });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
  });

  it('does not start one the app already started itself', async () => {
    const s = await startSetup('2026-12-09T14:30:00');
    s.push.registerLiveActivity(ACTIVITY, { ...trip, environment: 'production', deviceToken: TOKEN_A });
    await s.watcher.tick();
    expect(s.sender.sent.filter((push) => (push.payload as any).aps.event === 'start')).toEqual([]);
    expect(s.repository.startTokens.get(START)?.trips[0]?.started).toBe(true);
  });

  it('tries again after a failure that may pass, and forgets a token APNs calls gone', async () => {
    const s = await startSetup('2026-12-09T14:30:00');
    s.sender.respond = () => ({ ok: false, status: 500, reason: 'InternalServerError', unregistered: false });
    await s.watcher.tick();
    expect(s.repository.startTokens.get(START)?.trips[0]?.started).toBe(false);
    s.sender.respond = () => ({ ok: false, status: 410, reason: 'Unregistered', unregistered: true });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(2);
    expect(s.repository.startTokens.get(START)).toBeNull();
  });

  it('starts nothing for a train already cancelled', async () => {
    const s = await startSetup('2026-12-09T16:40:00', { ...notStarted(null), status: 'cancelled' });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
    expect(s.repository.startTokens.get(START)?.trips[0]?.started).toBe(true);
  });

  it('starts nothing for a device that is not validated, and needs a registered device', async () => {
    const s = setup({ now: '2026-12-09T14:30:00' });
    s.sender.check = () => ({ ok: false, status: 503, reason: 'ServiceUnavailable', unregistered: false });
    await s.register(TOKEN_A, { prefs: NONE, trips: [] });
    s.push.registerStartToken(START, { environment: 'production', deviceToken: TOKEN_A, trips: [trip] });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
    expect(s.provider.getTimetable).not.toHaveBeenCalled();
    expect(() => s.push.registerStartToken(START, { environment: 'production', deviceToken: TOKEN_B, trips: [trip] })).toThrow(/not registered/);
  });
});

/** Kota left at 03:25 (on time), heading for New Delhi `delayMinutes` late. */
const pastKota = (delayMinutes = 0, overrides: Partial<LiveSnapshot> = {}): LiveSnapshot =>
  running(delayMinutes, {
    lastStationCode: 'KOTA',
    nextStationCode: 'NDLS',
    stops: [
      stop('MMCT', 'departed', { expectedDeparture: at('2026-12-09T17:00:00'), delayMinutes: 0 }),
      stop('KOTA', 'departed', { expectedDeparture: at('2026-12-10T03:25:00'), delayMinutes: 0 }),
      stop('NDLS', 'upcoming', { delayMinutes }),
    ],
    ...overrides,
  });

/** Arrived at New Delhi at 08:41, 9 min late. */
const arrived = (): LiveSnapshot =>
  pastKota(9, {
    status: 'arrived',
    lastStationCode: 'NDLS',
    nextStationCode: 'NDLS',
    stops: [
      stop('MMCT', 'departed', { expectedDeparture: at('2026-12-09T17:00:00'), delayMinutes: 0 }),
      stop('KOTA', 'departed', { expectedDeparture: at('2026-12-10T03:25:00'), delayMinutes: 0 }),
      stop('NDLS', 'departed', { expectedArrival: at('2026-12-10T08:41:00'), delayMinutes: 9 }),
    ],
  });

const ONLY_ARRIVAL: PushPrefsInput = { ...NONE, arrival: true };
const ONLY_JOURNEY: PushPrefsInput = { ...NONE, journey: true };
const friend = (level: 'arrived' | 'basics' | 'everything', fields: Partial<FriendTripInput> = {}): FriendTripInput => ({
  ...trip,
  name: 'Aarav',
  friendID: 'friend-1',
  level,
  ...fields,
});
/** What an English reader sees of an alert. */
const shown = (push: Push): { title: string; body: string } => {
  const { title, body } = (push.payload as any).aps.alert;
  return { title, body };
};
const titles = (sender: FakeSender): string[] =>
  sender.sent.filter((push) => push.pushType === 'alert').map((push) => (push.payload as any).aps.alert.title);

describe('PushWatcher approaching and along the way', () => {
  it('sends an approaching alert about 30 minutes before arrival, then the arrival alert', async () => {
    const s = setup({ now: '2026-12-10T07:55:00', live: pastKota() });
    await s.register(TOKEN_A, { prefs: ONLY_ARRIVAL });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    s.clock.set(at('2026-12-10T08:04:00'));
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['About 28 min to New Delhi. Due at 08:32.']);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified).toMatchObject({ approaching: true, arrival: false });

    s.clock.set(at('2026-12-10T08:17:00'));
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['About 28 min to New Delhi. Due at 08:32.', 'Arriving at New Delhi in about 15 min. Platform 3.']);
  });

  it('leaves the approaching alert out when it is already in the last 15 minutes', async () => {
    const s = setup({ now: '2026-12-10T08:20:00', live: pastKota() });
    await s.register(TOKEN_A, { prefs: ONLY_ARRIVAL });
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Arriving at New Delhi in about 12 min. Platform 3.']);
    expect(s.repository.devices.get(TOKEN_A)?.trips[0]?.notified).toMatchObject({ approaching: true, arrival: true });
  });

  it('announces leaving the boarding station and the destination being the next stop, once each', async () => {
    const s = setup({ now: '2026-12-09T17:05:00', live: running(0) });
    await s.register(TOKEN_A, { prefs: ONLY_JOURNEY });
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual(['Left Mumbai Central at 17:00, on time. Arrives New Delhi at 08:32.']);

    s.state.live = pastKota(25);
    s.clock.set(at('2026-12-10T03:30:00'));
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.bodies()).toEqual([
      'Left Mumbai Central at 17:00, on time. Arrives New Delhi at 08:32.',
      'Next stop: New Delhi, about 5 h 27 min. Platform 3.',
    ]);
    // Nothing for a user without the preference.
    const quiet = setup({ now: '2026-12-09T17:05:00', live: running(0) });
    await quiet.register(TOKEN_A, { prefs: NONE });
    await quiet.watcher.tick();
    expect(quiet.sender.sent).toEqual([]);
  });

  it('passes over a departure seen long after it, and has no next-stop alert on a one-leg journey', async () => {
    const late = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    await late.register(TOKEN_A, { prefs: ONLY_JOURNEY });
    await late.watcher.tick();
    expect(late.sender.sent).toEqual([]);
    expect(late.repository.devices.get(TOKEN_A)?.trips[0]?.notified.departed).toBe(true);

    const oneLeg = setup({ now: '2026-12-10T03:30:00', live: pastKota() });
    await oneLeg.register(TOKEN_A, { prefs: ONLY_JOURNEY, trips: [{ ...trip, fromCode: 'KOTA', pnr: null }] });
    await oneLeg.watcher.tick();
    expect(oneLeg.sender.bodies()).toEqual(['Left Kota Jn at 03:25, on time. Arrives New Delhi at 08:32.']);
    expect(oneLeg.repository.devices.get(TOKEN_A)?.trips[0]?.notified).toMatchObject({ departed: true, nextStop: true });
  });
});

describe("PushWatcher friends' trains", () => {
  it('sends a friend alert with the friend in the title and in the payload', async () => {
    const s = setup({ now: '2026-12-10T08:45:00', live: arrived() });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('arrived')] });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([
      {
        token: TOKEN_A,
        environment: 'production',
        pushType: 'alert',
        topic: 'in.co.trainy.app',
        priority: 10,
        expiresAt: Date.parse(at('2026-12-10T20:45:00')),
        collapseId: expect.stringMatching(/^[0-9a-f]{32}$/),
        payload: {
          aps: {
            alert: {
              title: "Aarav's train has arrived",
              body: '12951 Mumbai Rajdhani reached New Delhi at 08:41, 9 min late.',
              'loc-key': '%@ reached %@ at %@, %@ min late.',
              'loc-args': ['12951 Mumbai Rajdhani', 'New Delhi', '08:41', '9'],
              'title-loc-key': "%@'s train has arrived",
              'title-loc-args': ['Aarav'],
            },
            sound: 'default',
            'thread-id': 'friend-friend-1-12951-2026-12-09',
          },
          trip: { trainNumber: '12951', date: '2026-12-09' },
          friend: { name: 'Aarav', friendID: 'friend-1' },
        },
      },
    ]);
    expect(s.repository.devices.get(TOKEN_A)?.friendTrips[0]?.notified).toMatchObject({ arrival: true, done: true });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent).toHaveLength(1);
  });

  it('arrived: only the arrival, nothing on the way', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5', 40) });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('arrived')] });
    await s.watcher.tick();
    s.state.live = running(60);
    s.clock.set(at('2026-12-09T17:10:00'));
    await s.watcher.tick();
    s.state.live = pastKota(9);
    s.clock.set(at('2026-12-10T08:00:00'));
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    s.state.live = arrived();
    s.clock.set(at('2026-12-10T08:42:00'));
    await s.watcher.tick();
    expect(titles(s.sender)).toEqual(["Aarav's train has arrived"]);
  });

  it('arrived: a cancellation ends the watch quietly', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: { ...notStarted(null), status: 'cancelled' } });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('arrived')] });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);
    expect(s.repository.devices.get(TOKEN_A)?.friendTrips[0]?.notified.done).toBe(true);
  });

  it('basics: departure, delays from 30 min in steps of 30, about an hour before arrival, and the arrival', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5', 20) });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('basics')] });
    await s.watcher.tick();
    expect(s.sender.sent).toEqual([]);

    const step = async (live: LiveSnapshot, time: string) => {
      s.state.live = live;
      s.clock.set(at(time));
      await s.watcher.tick();
    };
    await step(running(10), '2026-12-09T17:10:00');
    await step(running(35), '2026-12-09T17:30:00');
    await step(running(50), '2026-12-09T17:50:00');
    await step(running(66), '2026-12-09T18:10:00');
    await step(running(40), '2026-12-09T18:30:00');
    await step(pastKota(20), '2026-12-10T07:55:00');
    await step(arrived(), '2026-12-10T08:45:00');
    expect(s.sender.sent.map(shown)).toEqual([
      { title: "Aarav's train has left", body: '12951 Mumbai Rajdhani left Mumbai Central at 17:00, on time. Due in New Delhi at 08:42.' },
      { title: "Aarav's train is running late", body: '12951 Mumbai Rajdhani is running 35 min late. Due in New Delhi at 09:07.' },
      { title: "Aarav's train is running late", body: '12951 Mumbai Rajdhani is running 66 min late. Due in New Delhi at 09:38.' },
      { title: "Aarav's train is nearly there", body: '12951 Mumbai Rajdhani is due in New Delhi at 08:52, in about 57 min.' },
      { title: "Aarav's train has arrived", body: '12951 Mumbai Rajdhani reached New Delhi at 08:41, 9 min late.' },
    ]);
  });

  it('basics: announces a cancellation once', async () => {
    const s = setup({ now: '2026-12-09T16:40:00', live: { ...notStarted(null), status: 'cancelled' } });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('basics')] });
    await s.watcher.tick();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.sender.sent.map(shown)).toEqual([
      { title: "Aarav's train is cancelled", body: '12951 Mumbai Rajdhani on 9 Dec is cancelled.' },
    ]);
  });

  it('everything: every delay change of 15 min either way and the platform at their destination', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5', 15) });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('everything')] });
    await s.watcher.tick();
    const step = async (live: LiveSnapshot, time: string) => {
      s.state.live = live;
      s.clock.set(at(time));
      await s.watcher.tick();
    };
    await step(running(15), '2026-12-09T17:20:00');
    await step(running(0), '2026-12-09T17:40:00');
    expect(s.sender.sent.map(shown)).toEqual([
      { title: "Aarav's train is running late", body: '12951 Mumbai Rajdhani is running 15 min late. Leaves Mumbai Central at 17:15.' },
      { title: "Platform for Aarav's train", body: 'Platform 3 at New Delhi for 12951 Mumbai Rajdhani.' },
      { title: "Aarav's train has left", body: '12951 Mumbai Rajdhani left Mumbai Central at 17:00, on time. Due in New Delhi at 08:47.' },
      { title: "Aarav's train is on time", body: '12951 Mumbai Rajdhani is back on time. Due in New Delhi at 08:32.' },
    ]);
  });

  it("keeps a friend's trip apart from the user's own trip on the same train", async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(35) });
    await s.register(TOKEN_A, { prefs: { ...NONE, delays: true }, trips: [{ ...trip, pnr: null }], friendTrips: [friend('basics')] });
    await s.watcher.tick();
    expect(s.sender.sent.map((push) => [(push.payload as any).aps.alert.title, (push.payload as any).friend?.name ?? null])).toEqual([
      ['12951 Mumbai Rajdhani', null],
      ["Aarav's train is running late", 'Aarav'],
    ]);
    const device = s.repository.devices.get(TOKEN_A)!;
    expect(device.trips[0]?.notified.delay).toBe(35);
    expect(device.friendTrips[0]?.notified.delay).toBe(35);

    // Two friends on the same journey are two trips.
    await s.register(TOKEN_B, { prefs: NONE, trips: [], friendTrips: [friend('basics'), friend('basics', { name: 'Diya', friendID: 'friend-2' })] });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(titles(s.sender).slice(2)).toEqual(["Aarav's train is running late", "Diya's train is running late"]);
  });

  it('reads each run once per tick however many own and friend trips are on it', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(0) });
    await s.register(TOKEN_A, { friendTrips: [friend('everything'), friend('arrived', { friendID: 'friend-2', fromCode: 'KOTA' })] });
    await s.register(TOKEN_B, { prefs: NONE, trips: [], friendTrips: [friend('basics')] });
    await s.register(TOKEN_C, { prefs: NONE, trips: [], friendTrips: [friend('basics', { trainNumber: '12952' })] });
    const stats = await s.watcher.tick();
    expect(stats.runs).toBe(2);
    expect(s.provider.getLiveStatus).toHaveBeenCalledTimes(2);
    expect(s.provider.getLiveStatus.mock.calls.map((call: unknown[]) => call[0]).sort()).toEqual(['12951', '12952']);
    for (let minute = 0; minute < 10; minute += 1) {
      s.clock.advance(MINUTE);
      await s.watcher.tick();
    }
    expect(s.provider.getLiveStatus).toHaveBeenCalledTimes(2);
  });

  it("watches a registration that has only friends' trips once its token is validated", async () => {
    const s = setup({ now: '2026-12-09T17:10:00', live: running(0) });
    await s.register(TOKEN_A, { prefs: NONE, trips: [], friendTrips: [friend('basics')] });
    expect(s.repository.devices.get(TOKEN_A)).toMatchObject({ validated: true, trips: [] });
    await s.watcher.tick();
    expect(titles(s.sender)).toEqual(["Aarav's train has left"]);
  });
});

describe('PushWatcher on Android (FCM)', () => {
  const FCM_A = 'dK3x9-Fq_RmA:APA91bH' + 'Zq7'.repeat(40);
  const FCM_B = 'eL4y0-Gr_SnB:APA91bJ' + 'Xw8'.repeat(40);

  it('sends alerts as FCM data messages with the same ids as the APNs payload, and APNs alerts as before', async () => {
    const s = setup({ now: '2026-12-09T16:35:00', live: notStarted('5'), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A);
    await s.register(TOKEN_A);
    expect(s.repository.devices.get(FCM_A)).toMatchObject({ platform: 'android', environment: 'production', validated: true });
    expect(s.fcm.checks).toEqual([{ token: FCM_A, data: { kind: 'check' }, validateOnly: true }]);
    await s.watcher.tick();
    expect(s.fcm.sent).toEqual([
      {
        token: FCM_A,
        data: {
          kind: 'platform',
          title: '12951 Mumbai Rajdhani',
          body: 'Platform 5 at Mumbai Central',
          bodyKey: 'Platform %@ at %@',
          bodyArgs: '["5","Mumbai Central"]',
          threadId: '12951-2026-12-09',
          trainNumber: '12951',
          date: '2026-12-09',
          fromCode: 'MMCT',
          toCode: 'NDLS',
        },
      },
    ]);
    expect(s.sender.sent).toHaveLength(1);
    expect(s.sender.sent[0]).toMatchObject({ token: TOKEN_A, pushType: 'alert' });
    expect(s.sender.sent[0]!.payload).not.toHaveProperty('kind');
    // Remembered like on iOS: not sent twice.
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.fcm.sent).toHaveLength(1);
  });

  it("sends a friend's alert with friendID and friendName", async () => {
    const s = setup({ now: '2026-12-10T08:45:00', live: arrived(), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A, { prefs: NONE, trips: [], friendTrips: [friend('arrived')] });
    await s.watcher.tick();
    expect(s.fcm.sent.map((message) => message.data)).toEqual([
      {
        kind: 'friendArrived',
        title: "Aarav's train has arrived",
        body: '12951 Mumbai Rajdhani reached New Delhi at 08:41, 9 min late.',
        bodyKey: '%@ reached %@ at %@, %@ min late.',
        bodyArgs: '["12951 Mumbai Rajdhani","New Delhi","08:41","9"]',
        titleKey: "%@'s train has arrived",
        titleArgs: '["Aarav"]',
        threadId: 'friend-friend-1-12951-2026-12-09',
        trainNumber: '12951',
        date: '2026-12-09',
        fromCode: 'MMCT',
        toCode: 'NDLS',
        friendID: 'friend-1',
        friendName: 'Aarav',
      },
    ]);
  });

  it('names every kind of own alert', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A);
    await s.watcher.tick();
    expect(s.fcm.sent.map((message) => message.data.kind)).toEqual(['platform', 'delay']);
    expect(s.fcm.sent.every((message) => Object.values(message.data).every((value) => typeof value === 'string'))).toBe(true);
  });

  it('removes a device (and its Live Updates) whose token FCM calls unregistered', async () => {
    const fcm = new FakeFcm();
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), fcm });
    await s.registerAndroid(FCM_A);
    s.push.registerLiveUpdates(FCM_A, { trips: [trip] });
    fcm.respond = () => ({ ok: false, status: 404, reason: 'UNREGISTERED', unregistered: true });
    await s.watcher.tick();
    expect(s.repository.devices.get(FCM_A)).toBeNull();
    expect(s.repository.liveUpdates.get(FCM_A)).toBeNull();
  });

  it('refuses a token FCM calls invalid at registration, and stores one it could not check unvalidated', async () => {
    const fcm = new FakeFcm();
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), fcm });
    fcm.check = () => ({ ok: false, status: 400, reason: 'INVALID_ARGUMENT', unregistered: true });
    await expect(s.registerAndroid(FCM_A)).rejects.toThrow('This push token is not valid for Trainy.');
    expect(s.repository.devices.get(FCM_A)).toBeNull();
    fcm.check = () => ({ ok: false, status: 503, reason: 'UNAVAILABLE', unregistered: false });
    await s.registerAndroid(FCM_B);
    expect(s.repository.devices.get(FCM_B)?.validated).toBe(false);
    // Checked again by the watcher, then watched.
    fcm.check = () => ({ ok: true });
    await s.watcher.tick();
    expect(s.repository.devices.get(FCM_B)?.validated).toBe(true);
  });

  it('does not watch Android devices without FCM, nor iOS devices without APNs', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(30), sender: new DisabledPushSender(), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A);
    await s.register(TOKEN_A);
    await s.watcher.tick();
    expect(s.fcm.sent.length).toBeGreaterThan(0);
    expect(s.repository.devices.get(TOKEN_A)?.validated).toBe(false);

    const t = setup({ now: '2026-12-09T22:10:00', live: running(30) });
    await t.registerAndroid(FCM_A);
    expect(t.repository.devices.get(FCM_A)?.validated).toBe(false);
    await t.watcher.tick();
    expect(t.provider.getLiveStatus).not.toHaveBeenCalled();
  });

  it('sends Live Updates with the Live Activity content state as JSON, only when it changes', async () => {
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A, { prefs: NONE, trips: [] });
    s.push.registerLiveUpdates(FCM_A, { trips: [trip] });
    await s.watcher.tick();
    const now = unix('2026-12-09T22:10:00');
    expect(s.fcm.sent).toEqual([
      {
        token: FCM_A,
        data: {
          kind: 'live',
          event: 'update',
          state: JSON.stringify({
            status: 'running',
            delayMinutes: 20,
            nextStopName: 'Kota Jn',
            nextStopArrival: unix('2026-12-10T03:35:00'),
            destinationArrival: unix('2026-12-10T08:52:00'),
            platform: '3',
            progress: 0.324,
            updatedAt: now,
            originDeparture: unix('2026-12-09T17:00:00'),
            originDelayMinutes: 0,
            destinationDelayMinutes: 20,
          }),
          trainNumber: '12951',
          date: '2026-12-09',
          fromCode: 'MMCT',
          toCode: 'NDLS',
          timestamp: String(now),
          staleDate: String(now + 30 * 60),
        },
        collapseKey: 'live-12951-2026-12-09-MMCT-NDLS',
        ttlSeconds: 30 * 60,
      },
    ]);
    ContentStateSchema.parse(JSON.parse(s.fcm.sent[0]!.data.state!));

    // Same reading: nothing.
    s.clock.advance(5 * MINUTE);
    await s.watcher.tick();
    expect(s.fcm.sent).toHaveLength(1);
    // A new reading that changes the content.
    s.state.live = running(25);
    s.clock.advance(15 * MINUTE);
    await s.watcher.tick();
    expect(s.fcm.sent).toHaveLength(2);
    expect(JSON.parse(s.fcm.sent[1]!.data.state!)).toMatchObject({ delayMinutes: 25 });
  });

  it('ends a Live Update at the destination and drops that trip', async () => {
    const s = setup({ now: '2026-12-10T08:40:00', live: running(0, { status: 'arrived' }), fcm: new FakeFcm() });
    await s.registerAndroid(FCM_A, { prefs: NONE, trips: [] });
    s.push.registerLiveUpdates(FCM_A, { trips: [trip] });
    await s.watcher.tick();
    const now = unix('2026-12-10T08:40:00');
    expect(s.fcm.sent).toHaveLength(1);
    expect(s.fcm.sent[0]!.data).toMatchObject({ kind: 'live', event: 'end', staleDate: String(now + 15 * 60), dismissalDate: String(now + 15 * 60) });
    expect(JSON.parse(s.fcm.sent[0]!.data.state!)).toMatchObject({ status: 'arrived', progress: 1 });
    expect(s.repository.liveUpdates.get(FCM_A)).toBeNull();
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(s.fcm.sent).toHaveLength(1);
  });

  it('keeps a Live Update after a failure that may pass and sends it again', async () => {
    const fcm = new FakeFcm();
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20), fcm });
    await s.registerAndroid(FCM_A, { prefs: NONE, trips: [] });
    s.push.registerLiveUpdates(FCM_A, { trips: [trip] });
    fcm.respond = () => ({ ok: false, status: 503, reason: 'UNAVAILABLE', unregistered: false });
    await s.watcher.tick();
    expect(s.repository.liveUpdates.get(FCM_A)?.trips[0]?.lastSent).toBeNull();
    fcm.respond = () => ({ ok: true });
    s.clock.advance(MINUTE);
    await s.watcher.tick();
    expect(fcm.sent).toHaveLength(2);
    expect(s.repository.liveUpdates.get(FCM_A)?.trips[0]?.lastSent).not.toBeNull();
  });

  it('watches Live Updates only for a validated Android device with the same token', async () => {
    const fcm = new FakeFcm();
    const s = setup({ now: '2026-12-09T22:10:00', live: running(20), fcm });
    fcm.check = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    await s.registerAndroid(FCM_A, { prefs: NONE, trips: [] });
    s.push.registerLiveUpdates(FCM_A, { trips: [trip] });
    fcm.check = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    await s.watcher.tick();
    expect(fcm.sent).toHaveLength(0);
    expect(() => s.push.registerLiveUpdates(FCM_B, { trips: [trip] })).toThrow('not registered');
    await s.register(TOKEN_A);
    expect(() => s.push.registerLiveUpdates(TOKEN_A, { trips: [trip] })).toThrow('not registered');
  });
});
