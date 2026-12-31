import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ErrorEnvelopeSchema } from '../../src/domain/contract.js';
import type { Push, PushResult, PushSender } from '../../src/push/ApnsSender.js';
import type { FcmMessage, FcmPushSender } from '../../src/push/FcmSender.js';
import { filePushRepository, memoryPushRepository, type PushRepository } from '../../src/push/PushRepository.js';
import { PushService } from '../../src/push/PushService.js';
import { DAY, MINUTE, TestClock } from '../helpers.js';
import { createTestApp, type TestApp } from '../http/testApp.js';

const TOKEN = 'ABCDEF0123456789'.repeat(4);
const token = TOKEN.toLowerCase();
const ACTIVITY = 'f'.repeat(160);
const START = '9'.repeat(160);
const trip = { trainNumber: '12951', date: '2026-12-10', fromCode: 'mmct', toCode: 'NDLS', pnr: '8524631907' };
const body = {
  environment: 'production',
  prefs: { platform: true, delays: true, chart: false, arrival: true },
  trips: [trip],
};
const journey = { trainNumber: '12951', date: '2026-12-10', fromCode: 'MMCT', toCode: 'NDLS' };

/** APNs as seen by the server: every push is recorded; `answer` decides the reply. */
class FakeApns implements PushSender {
  readonly enabled = true;
  readonly sent: Push[] = [];
  answer: (push: Push) => PushResult = () => ({ ok: true });
  async send(push: Push): Promise<PushResult> {
    this.sent.push(push);
    return this.answer(push);
  }
  close(): void {}
}

describe('push registration endpoints', () => {
  let repository: PushRepository;
  let test: TestApp;
  let lines: string[];

  const build = (env: Record<string, string> = {}, sender?: PushSender) => {
    repository = memoryPushRepository();
    lines = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    test = createTestApp(env, { pushRepository: repository, logger, ...(sender ? { pushSender: sender } : {}) }, '2026-12-10T12:00:00+05:30');
  };

  beforeEach(() => build());

  const send = async (method: 'PUT' | 'DELETE', url: string, payload?: unknown) => {
    const response = await test.app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) });
    return { status: response.statusCode, body: response.body === '' ? null : response.json() };
  };

  it('stores a device registration and answers 204 (unvalidated without APNs)', async () => {
    const response = await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect(response).toEqual({ status: 204, body: null });
    expect(repository.devices.get(token)).toEqual({
      token,
      platform: 'ios',
      environment: 'production',
      prefs: { ...body.prefs, journey: false },
      trips: [
        {
          trainNumber: '12951',
          date: '2026-12-10',
          fromCode: 'MMCT',
          toCode: 'NDLS',
          pnr: '8524631907',
          notified: {
            platformFrom: null,
            platformTo: null,
            delay: 0,
            cancelled: false,
            chart: false,
            arrival: false,
            done: false,
            approaching: false,
            departed: false,
            nextStop: false,
          },
        },
      ],
      friendTrips: [],
      validated: false,
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
    });
  });

  it('accepts but discards legacy trip platform flags', async () => {
    const other = { ...trip, trainNumber: '12002' };
    const third = { ...trip, trainNumber: '12003' };
    await send('PUT', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, platform: false }, { ...other, platform: true }, third] });
    expect(repository.devices.get(token)?.trips.every((stored) => !('platform' in stored))).toBe(true);
    expect((await send('PUT', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, platform: 'yes' }] })).body).toEqual({
      error: { code: 'bad_request', message: 'The trip platform setting must be true or false.' },
    });
  });

  it('replaces the registration on every PUT', async () => {
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    test.clock.advance(MINUTE);
    const next = { environment: 'sandbox', prefs: { platform: false, delays: false, chart: true, arrival: false }, trips: [] };
    expect((await send('PUT', `/v1/devices/${TOKEN}`, next)).status).toBe(204);
    expect(repository.devices.get(token)).toMatchObject({
      environment: 'sandbox',
      prefs: next.prefs,
      trips: [],
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:01:00+05:30',
    });
    expect(repository.devices.size).toBe(1);
  });

  it('accepts a missing or null PNR and drops repeated trips', async () => {
    const { pnr: _pnr, ...withoutPnr } = trip;
    await send('PUT', `/v1/devices/${TOKEN}`, { ...body, trips: [withoutPnr, { ...trip, pnr: null }] });
    expect(repository.devices.get(token)?.trips.map((stored) => stored.pnr)).toEqual([null]);
  });

  it('stores the journey preference and friends\' trips, also for a device with no trips of its own', async () => {
    const friendTrip = { trainNumber: '12952', date: '2026-12-10', fromCode: 'ndls', toCode: 'MMCT', name: ' Aarav ', friendID: 'F-1', level: 'basics', extra: 1 };
    const response = await send('PUT', `/v1/devices/${TOKEN}`, {
      ...body,
      prefs: { ...body.prefs, journey: true },
      trips: [],
      friendTrips: [friendTrip, friendTrip, { ...friendTrip, friendID: 'F-2', level: 'everything' }],
    });
    expect(response.status).toBe(204);
    const stored = repository.devices.get(token)!;
    expect(stored.prefs.journey).toBe(true);
    expect(stored.trips).toEqual([]);
    expect(stored.friendTrips).toEqual([
      { trainNumber: '12952', date: '2026-12-10', fromCode: 'NDLS', toCode: 'MMCT', name: 'Aarav', friendID: 'F-1', level: 'basics', notified: expect.objectContaining({ done: false }) },
      { trainNumber: '12952', date: '2026-12-10', fromCode: 'NDLS', toCode: 'MMCT', name: 'Aarav', friendID: 'F-2', level: 'everything', notified: expect.objectContaining({ done: false }) },
    ]);

    // Older app versions send neither: no journey alerts, no friends' trips.
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect(repository.devices.get(token)).toMatchObject({ prefs: { journey: false }, friendTrips: [] });
  });

  it('keeps what was sent for a friend\'s trip that stays, apart from own trips', async () => {
    const friendTrip = { ...journey, name: 'Aarav', friendID: 'F-1', level: 'arrived' };
    await send('PUT', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [friendTrip] });
    const stored = repository.devices.get(token)!;
    stored.friendTrips[0]!.notified = { ...stored.friendTrips[0]!.notified, delay: 30, departed: true };
    repository.devices.put(stored);
    await send('PUT', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...friendTrip, level: 'everything' }] });
    const after = repository.devices.get(token)!;
    expect(after.friendTrips[0]).toMatchObject({ level: 'everything', notified: { delay: 30, departed: true } });
    expect(after.trips[0]?.notified).toMatchObject({ delay: 0, departed: false });
  });

  it('deletes a registration, also an unknown one, with 204', async () => {
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect(await send('DELETE', `/v1/devices/${TOKEN}`)).toEqual({ status: 204, body: null });
    expect(repository.devices.get(token)).toBeNull();
    expect((await send('DELETE', `/v1/devices/${TOKEN}`)).status).toBe(204);
  });

  it.each([
    ['a short token', `/v1/devices/${'a'.repeat(63)}`, body, 'The push token must be 64 to 200 hexadecimal characters.'],
    ['a long token', `/v1/devices/${'a'.repeat(201)}`, body, 'The push token must be 64 to 200 hexadecimal characters.'],
    ['a token that is not hex', `/v1/devices/${'g'.repeat(64)}`, body, 'The push token must be 64 to 200 hexadecimal characters.'],
    ['an unknown environment', `/v1/devices/${TOKEN}`, { ...body, environment: 'staging' }, 'The environment must be sandbox or production.'],
    ['missing prefs', `/v1/devices/${TOKEN}`, { ...body, prefs: undefined }, 'The prefs must be an object.'],
    ['a preference that is not a boolean', `/v1/devices/${TOKEN}`, { ...body, prefs: { ...body.prefs, chart: 'yes' } }, 'The chart preference must be true or false.'],
    ['21 trips', `/v1/devices/${TOKEN}`, { ...body, trips: Array.from({ length: 21 }, () => trip) }, 'At most 20 trips can be registered.'],
    ['a 4-digit train', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, trainNumber: '1295' }] }, 'The train number must be exactly 5 digits.'],
    ['an impossible date', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, date: '2026-02-30' }] }, 'The date must be a real calendar date written as YYYY-MM-DD.'],
    ['a bad station code', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, toCode: 'NEW DELHI' }] }, 'The toCode station must be 1 to 10 letters or digits.'],
    ['a bad PNR', `/v1/devices/${TOKEN}`, { ...body, trips: [{ ...trip, pnr: '12345' }] }, 'The PNR must be 10 digits or null.'],
    ['a journey preference that is not a boolean', `/v1/devices/${TOKEN}`, { ...body, prefs: { ...body.prefs, journey: 1 } }, 'The journey preference must be true or false.'],
    ['friendTrips that are not a list', `/v1/devices/${TOKEN}`, { ...body, friendTrips: {} }, 'The friendTrips must be a list.'],
    ['21 friend trips', `/v1/devices/${TOKEN}`, { ...body, friendTrips: Array.from({ length: 21 }, () => ({ ...journey, name: 'Aarav', friendID: 'F', level: 'basics' })) }, 'At most 20 friend trips can be registered.'],
    ['an unknown friend level', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, name: 'Aarav', friendID: 'F', level: 'all' }] }, 'The friend alert level must be arrived, basics or everything.'],
    ['a friend without a name', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, friendID: 'F', level: 'basics' }] }, "The friend's name is required."],
    ['a friend name over 40 characters', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, name: 'A'.repeat(41), friendID: 'F', level: 'basics' }] }, "The friend's name must be at most 40 characters."],
    ['a friendID over 64 characters', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, name: 'Aarav', friendID: 'F'.repeat(65), level: 'basics' }] }, 'The friendID must be at most 64 characters.'],
    ['an empty friendID', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, name: 'Aarav', friendID: '', level: 'basics' }] }, 'The friendID is required.'],
    ['a friend trip with a bad train', `/v1/devices/${TOKEN}`, { ...body, friendTrips: [{ ...journey, trainNumber: '1', name: 'Aarav', friendID: 'F', level: 'basics' }] }, 'The train number must be exactly 5 digits.'],
  ])('refuses %s with 400', async (_name, url, payload, message) => {
    const response = await send('PUT', url, payload);
    expect(response).toEqual({ status: 400, body: { error: { code: 'bad_request', message } } });
    ErrorEnvelopeSchema.parse(response.body);
    expect(repository.devices.size).toBe(0);
  });

  it('checks a new device token with APNs and refuses one APNs does not know', async () => {
    const apns = new FakeApns();
    build({}, apns);
    expect((await send('PUT', `/v1/devices/${TOKEN}`, body)).status).toBe(204);
    expect(apns.sent).toEqual([
      { token, environment: 'production', pushType: 'background', topic: 'in.co.trainy.app', priority: 5, payload: { aps: { 'content-available': 1 } } },
    ]);
    expect(repository.devices.get(token)?.validated).toBe(true);

    apns.answer = () => ({ ok: false, status: 400, reason: 'BadDeviceToken', unregistered: true });
    const fake = 'a'.repeat(64);
    expect(await send('PUT', `/v1/devices/${fake}`, body)).toEqual({
      status: 400,
      body: { error: { code: 'bad_request', message: 'This push token is not valid for Trainy.' } },
    });
    expect(repository.devices.get(fake)).toBeNull();

    // APNs could not be reached: stored, but not trusted until a later check.
    apns.answer = () => ({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
    expect((await send('PUT', `/v1/devices/${fake}`, body)).status).toBe(204);
    expect(repository.devices.get(fake)?.validated).toBe(false);
  });

  it('stores and deletes a Live Activity tied to a registered device', async () => {
    const payload = { environment: 'sandbox', deviceToken: TOKEN, ...journey };
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, payload)).body).toEqual({
      error: { code: 'not_found', message: 'This device is not registered for Trainy alerts yet. Register it first.' },
    });
    await send('PUT', `/v1/devices/${TOKEN}`, { ...body, environment: 'sandbox' });
    expect(await send('PUT', `/v1/live-activities/${ACTIVITY}`, payload)).toEqual({ status: 204, body: null });
    expect(repository.liveActivities.get(ACTIVITY)).toEqual({
      token: ACTIVITY,
      environment: 'sandbox',
      deviceToken: token,
      ...journey,
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
      lastSent: null,
    });
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, { ...payload, trainNumber: 'x' })).status).toBe(400);
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, { ...payload, environment: undefined })).status).toBe(400);
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, { ...payload, deviceToken: undefined })).body.error.message).toBe(
      'The deviceToken is required.',
    );
    // The device is registered for the sandbox only.
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, { ...payload, environment: 'production' })).status).toBe(404);
    expect(await send('DELETE', `/v1/live-activities/${ACTIVITY}`)).toEqual({ status: 204, body: null });
    expect(repository.liveActivities.get(ACTIVITY)).toBeNull();
    expect((await send('DELETE', `/v1/live-activities/${ACTIVITY}`)).status).toBe(204);
  });

  it('stores push-to-start tokens with their trips, and drops them with the device', async () => {
    const payload = { environment: 'production', deviceToken: TOKEN, trips: [journey, journey] };
    expect((await send('PUT', `/v1/live-activities/start-tokens/${START}`, payload)).status).toBe(404);
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect(await send('PUT', `/v1/live-activities/start-tokens/${START}`, payload)).toEqual({ status: 204, body: null });
    expect(repository.startTokens.get(START)).toEqual({
      token: START,
      environment: 'production',
      deviceToken: token,
      trips: [{ ...journey, started: false }],
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
    });
    const tooMany = { ...payload, trips: Array.from({ length: 21 }, () => journey) };
    expect((await send('PUT', `/v1/live-activities/start-tokens/${START}`, tooMany)).body.error.message).toBe('At most 20 trips can be registered.');

    expect(await send('DELETE', `/v1/live-activities/start-tokens/${START}`)).toEqual({ status: 204, body: null });
    expect(repository.startTokens.size).toBe(0);
    await send('PUT', `/v1/live-activities/start-tokens/${START}`, payload);
    await send('DELETE', `/v1/devices/${TOKEN}`);
    expect(repository.startTokens.size).toBe(0);
  });

  it('limits push registrations per client address', async () => {
    build({ PUSH_REGISTRATIONS_PER_MINUTE: '2' });
    expect((await send('PUT', `/v1/devices/${TOKEN}`, body)).status).toBe(204);
    expect((await send('PUT', `/v1/devices/${TOKEN}`, body)).status).toBe(204);
    const limited = await send('PUT', `/v1/live-activities/${ACTIVITY}`, { environment: 'production', deviceToken: TOKEN, ...journey });
    expect(limited).toEqual({ status: 429, body: { error: { code: 'rate_limited', message: 'Too many requests from this device. Please wait a moment.' } } });
    // Deleting is never limited, and other routes have their own, wider limit.
    expect((await send('DELETE', `/v1/devices/${TOKEN}`)).status).toBe(204);
    expect((await test.get('/v1/trains/search?q=raj')).status).toBe(200);
    test.clock.advance(MINUTE);
    expect((await send('PUT', `/v1/devices/${TOKEN}`, body)).status).toBe(204);
  });

  it('keeps tokens and PNRs out of the request log', async () => {
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    await send('PUT', `/v1/live-activities/${TOKEN}`, { environment: 'production', deviceToken: TOKEN, ...journey });
    await send('PUT', `/v1/live-activities/start-tokens/${TOKEN}`, { environment: 'production', deviceToken: TOKEN, trips: [journey] });
    const log = lines.join('');
    expect(log).toContain('/v1/devices/:token');
    expect(log).toContain('/v1/live-activities/:token');
    expect(log).toContain('/v1/live-activities/start-tokens/:token');
    expect(log.toLowerCase()).not.toContain(token);
    expect(log).not.toContain('8524631907');
  });
});

describe('PushService', () => {
  const NOW = '2026-12-10T12:00:00+05:30';
  const input = { environment: 'production' as const, prefs: { platform: true, delays: true, chart: true, arrival: true }, trips: [{ ...trip, fromCode: 'MMCT' }] };

  it('keeps what was sent for trips that stay when the registration is replaced', async () => {
    const clock = new TestClock(NOW);
    const service = new PushService({ repository: memoryPushRepository(), clock });
    await service.registerDevice(token, input);
    const stored = service.repository.devices.get(token)!;
    stored.trips[0]!.notified = { ...stored.trips[0]!.notified, platformFrom: '5', delay: 20, chart: true };
    service.repository.devices.put(stored);

    const other = { trainNumber: '12002', date: '2026-12-11', fromCode: 'NDLS', toCode: 'RKMP', pnr: null };
    await service.registerDevice(token, { ...input, trips: [other, { ...trip, fromCode: 'MMCT' }] });
    const [added, kept] = service.repository.devices.get(token)!.trips;
    expect(added?.notified).toMatchObject({ platformFrom: null, delay: 0, chart: false });
    expect(kept?.notified).toMatchObject({ platformFrom: '5', delay: 20, chart: true });

    // A different PNR on the same trip has its own chart to announce.
    await service.registerDevice(token, { ...input, trips: [{ ...trip, fromCode: 'MMCT', pnr: '1234567890' }] });
    expect(service.repository.devices.get(token)!.trips[0]!.notified).toMatchObject({ platformFrom: '5', chart: false });
  });

  it('keeps a start token trip started when it is registered again', async () => {
    const service = new PushService({ repository: memoryPushRepository(), clock: new TestClock(NOW) });
    await service.registerDevice(token, input);
    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [journey] });
    const stored = service.repository.startTokens.get(START)!;
    stored.trips[0]!.started = true;
    service.repository.startTokens.put(stored);
    const later = { ...journey, date: '2026-12-12' };
    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [later, journey] });
    expect(service.repository.startTokens.get(START)!.trips.map((item) => item.started)).toEqual([false, true]);
  });

  it('removes devices and start tokens not updated for 30 days and Live Activities after 2 days', async () => {
    const clock = new TestClock(NOW);
    const service = new PushService({ repository: memoryPushRepository(), clock });
    await service.registerDevice(token, input);
    service.registerLiveActivity('e'.repeat(64), { ...journey, environment: 'production', deviceToken: token });
    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [journey] });
    clock.advance(2 * DAY + MINUTE);
    expect(service.removeExpired()).toBe(1);
    expect(service.repository.liveActivities.size).toBe(0);
    clock.advance(28 * DAY);
    expect(service.removeExpired()).toBe(2);
    expect(service.repository.devices.size).toBe(0);
    expect(service.repository.startTokens.size).toBe(0);
  });

  it('keeps a registration until its last trip is over, but not for ever', async () => {
    const clock = new TestClock(NOW);
    const service = new PushService({ repository: memoryPushRepository(), clock });
    const day = (days: number) => new Date(clock.now() + days * DAY).toISOString().slice(0, 10);
    const inDays = (days: number) => ({ ...journey, date: day(days) });
    await service.registerDevice(token, { ...input, trips: [{ ...inDays(60), pnr: null }] });
    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [inDays(60)] });
    await service.registerDevice('9'.repeat(64), { ...input, trips: [{ ...inDays(1000), pnr: null }] });
    clock.advance(61 * DAY);
    expect(service.removeExpired()).toBe(0);
    clock.advance(5 * DAY);
    expect(service.removeExpired()).toBe(2);
    clock.advance(55 * DAY);
    expect(service.removeExpired()).toBe(1);
  });

  it('follows at most 20 Live Activities and one start token per device', async () => {
    const service = new PushService({ repository: memoryPushRepository(), clock: new TestClock(NOW) });
    await service.registerDevice(token, input);
    const activity = (index: number) => index.toString(16).padStart(64, 'a');
    for (let index = 0; index < 20; index += 1) {
      service.registerLiveActivity(activity(index), { ...journey, environment: 'production', deviceToken: token });
    }
    expect(() => service.registerLiveActivity(activity(20), { ...journey, environment: 'production', deviceToken: token })).toThrow(
      /Too many Live Activities/,
    );
    // Registering one of the 20 again is fine.
    service.registerLiveActivity(activity(3), { ...journey, environment: 'production', deviceToken: token });

    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [journey] });
    service.registerStartToken('8'.repeat(64), { environment: 'production', deviceToken: token, trips: [journey] });
    expect(service.repository.startTokens.list().map((start) => start.token)).toEqual(['8'.repeat(64)]);
  });

  it('refuses new registrations when full', async () => {
    const service = new PushService({ repository: memoryPushRepository(), clock: new TestClock(NOW), maxRecords: 1 });
    await service.registerDevice(token, input);
    await service.registerDevice(token, input);
    await expect(service.registerDevice('1'.repeat(64), input)).rejects.toThrow(/Too many devices/);
  });

  it('stays within the limit when new tokens register at the same time', async () => {
    // APNs answers only once every check has started, so all of them pass the first size check.
    const apns = new FakeApns();
    let release: () => void = () => {};
    const answered = new Promise<void>((resolve) => (release = resolve));
    apns.send = async (push) => {
      apns.sent.push(push);
      await answered;
      return { ok: true };
    };
    const service = new PushService({ repository: memoryPushRepository(), clock: new TestClock(NOW), sender: apns, maxRecords: 2 });
    const tokens = ['1', '2', '3'].map((digit) => digit.repeat(64));
    const results = tokens.map((each) => service.registerDevice(each, input));
    expect(apns.sent).toHaveLength(3);
    release();
    const settled = await Promise.allSettled(results);
    expect(settled.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect((settled[2] as PromiseRejectedResult).reason).toBeInstanceOf(Error);
    expect(String((settled[2] as PromiseRejectedResult).reason)).toMatch(/Too many devices/);
    expect(service.repository.devices.size).toBe(2);

    // A token already stored still updates while the store is full.
    await service.registerDevice(tokens[0]!, input);
    expect(service.repository.devices.size).toBe(2);
  });
});

describe('filePushRepository', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-push-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps one file per record, named without the token, and loads them again', async () => {
    const service = new PushService({ repository: filePushRepository(dir), clock: new TestClock('2026-12-10T12:00:00+05:30') });
    await service.registerDevice(token, {
      environment: 'production',
      prefs: { platform: true, delays: true, chart: true, arrival: true, journey: true },
      trips: [{ ...trip, fromCode: 'MMCT' }],
      friendTrips: [{ ...journey, name: 'Aarav', friendID: 'F-1', level: 'everything' }],
    });
    service.registerLiveActivity('e'.repeat(64), { ...journey, environment: 'production', deviceToken: token });
    service.registerStartToken(START, { environment: 'production', deviceToken: token, trips: [journey] });

    const names = readdirSync(join(dir, 'devices'));
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^[0-9a-f]{64}\.json$/);
    expect(names[0]).not.toContain(token);
    expect(JSON.parse(readFileSync(join(dir, 'devices', names[0]!), 'utf8')).token).toBe(token);
    expect(readdirSync(join(dir, 'live-activity-starts'))).toHaveLength(1);

    const reloaded = filePushRepository(dir);
    expect(reloaded.devices.get(token)).toEqual(service.repository.devices.get(token));
    expect(reloaded.liveActivities.get('e'.repeat(64))).toEqual(service.repository.liveActivities.get('e'.repeat(64)));
    expect(reloaded.startTokens.get(START)).toEqual(service.repository.startTokens.get(START));

    reloaded.devices.delete(token);
    expect(readdirSync(join(dir, 'devices'))).toEqual([]);
  });

  it('reads records written before validation, per-trip platform and device links existed', () => {
    const fileName = (value: string) => `${createHash('sha256').update(value).digest('hex')}.json`;
    mkdirSync(join(dir, 'devices'), { recursive: true });
    mkdirSync(join(dir, 'live-activities'), { recursive: true });
    const notified = { platformFrom: null, platformTo: null, delay: 0, cancelled: false, chart: false, arrival: false, done: false };
    const stamp = '2026-12-10T12:00:00+05:30';
    writeFileSync(
      join(dir, 'devices', fileName(token)),
      JSON.stringify({ token, environment: 'production', prefs: body.prefs, trips: [{ ...journey, pnr: null, notified }], createdAt: stamp, updatedAt: stamp }),
    );
    const activity = 'e'.repeat(64);
    writeFileSync(
      join(dir, 'live-activities', fileName(activity)),
      JSON.stringify({ token: activity, environment: 'production', ...journey, createdAt: stamp, updatedAt: stamp, lastSent: null }),
    );
    const loaded = filePushRepository(dir);
    expect(loaded.devices.get(token)).toMatchObject({ platform: 'ios', validated: false, trips: [{}] });
    // Written before journey alerts and friends' trips existed.
    expect(loaded.devices.get(token)).toMatchObject({
      prefs: { ...body.prefs, journey: false },
      friendTrips: [],
      trips: [{ notified: { ...notified, approaching: false, departed: false, nextStop: false } }],
    });
    expect(loaded.liveActivities.get(activity)).toMatchObject({ deviceToken: null });
  });
});

/** FCM as seen by the server: every message is recorded; `answer` decides the reply. */
class FakeFcm implements FcmPushSender {
  readonly enabled = true;
  readonly sent: FcmMessage[] = [];
  answer: (message: FcmMessage) => PushResult = () => ({ ok: true });
  async send(message: FcmMessage): Promise<PushResult> {
    this.sent.push(message);
    return this.answer(message);
  }
  close(): void {}
}

describe('Android push registration endpoints', () => {
  /** FCM tokens have upper case, colons, dashes and underscores: kept exactly. */
  const FCM = 'dK3x9-Fq_RmA:APA91bH' + 'Zq7'.repeat(40);
  const android = { platform: 'android', prefs: body.prefs, trips: [trip] };
  let repository: PushRepository;
  let test: TestApp;
  let fcm: FakeFcm;
  let lines: string[];

  beforeEach(() => {
    repository = memoryPushRepository();
    fcm = new FakeFcm();
    lines = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    test = createTestApp({}, { pushRepository: repository, fcmSender: fcm, logger }, '2026-12-10T12:00:00+05:30');
  });

  const send = async (method: 'PUT' | 'DELETE', url: string, payload?: unknown) => {
    const response = await test.app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) });
    return { status: response.statusCode, body: response.body === '' ? null : response.json() };
  };

  it('registers an Android device by its FCM token, checked with a validate_only send, no environment needed', async () => {
    expect(await send('PUT', `/v1/devices/${FCM}`, android)).toEqual({ status: 204, body: null });
    expect(fcm.sent).toEqual([{ token: FCM, data: { kind: 'check' }, validateOnly: true }]);
    expect(repository.devices.get(FCM)).toMatchObject({ token: FCM, platform: 'android', environment: 'production', validated: true });
    // An environment sent anyway is ignored.
    await send('PUT', `/v1/devices/${FCM}`, { ...android, environment: 'sandbox' });
    expect(repository.devices.get(FCM)?.environment).toBe('production');
    expect(fcm.sent).toHaveLength(1);
  });

  it('refuses a token FCM calls unregistered, and bad tokens and platforms', async () => {
    fcm.answer = () => ({ ok: false, status: 404, reason: 'UNREGISTERED', unregistered: true });
    expect((await send('PUT', `/v1/devices/${FCM}`, android)).body).toEqual({
      error: { code: 'bad_request', message: 'This push token is not valid for Trainy.' },
    });
    expect(repository.devices.size).toBe(0);
    expect((await send('PUT', `/v1/devices/${'x'.repeat(20)}`, android)).body.error.message).toBe('The push token must be an FCM registration token.');
    expect((await send('PUT', `/v1/devices/${FCM}`, { ...android, platform: 'windows' })).body.error.message).toBe('The platform must be ios or android.');
    // An FCM token is not an APNs token, and iOS still needs its environment.
    expect((await send('PUT', `/v1/devices/${FCM}`, { ...android, platform: 'ios', environment: 'production' })).body.error.message).toBe(
      'The push token must be 64 to 200 hexadecimal characters.',
    );
    expect((await send('PUT', `/v1/devices/${TOKEN}`, { prefs: body.prefs, trips: [] })).body.error.message).toBe(
      'The environment must be sandbox or production.',
    );
  });

  it('stores, replaces and deletes Live Updates for a registered Android device', async () => {
    const live = { trips: [journey, journey] };
    expect((await send('PUT', `/v1/live-updates/${FCM}`, live)).body).toEqual({
      error: { code: 'not_found', message: 'This device is not registered for Trainy alerts yet. Register it first.' },
    });
    await send('PUT', `/v1/devices/${FCM}`, android);
    expect(await send('PUT', `/v1/live-updates/${FCM}`, live)).toEqual({ status: 204, body: null });
    expect(repository.liveUpdates.get(FCM)).toEqual({
      token: FCM,
      trips: [{ ...journey, lastSent: null }],
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
    });
    const tooMany = { trips: Array.from({ length: 21 }, () => journey) };
    expect((await send('PUT', `/v1/live-updates/${FCM}`, tooMany)).body.error.message).toBe('At most 20 trips can be followed live.');
    expect((await send('PUT', `/v1/live-updates/${FCM}`, { trips: [{ ...journey, date: 'soon' }] })).status).toBe(400);
    // An empty list stops them all.
    expect((await send('PUT', `/v1/live-updates/${FCM}`, { trips: [] })).status).toBe(204);
    expect(repository.liveUpdates.get(FCM)).toBeNull();
    await send('PUT', `/v1/live-updates/${FCM}`, live);
    expect(await send('DELETE', `/v1/live-updates/${FCM}`)).toEqual({ status: 204, body: null });
    expect(repository.liveUpdates.size).toBe(0);
    // Deleting the device drops its Live Updates too.
    await send('PUT', `/v1/live-updates/${FCM}`, live);
    expect(await send('DELETE', `/v1/devices/${FCM}`)).toEqual({ status: 204, body: null });
    expect(repository.devices.get(FCM)).toBeNull();
    expect(repository.liveUpdates.size).toBe(0);
  });

  it('refuses Live Updates for an iOS device and Live Activities for an Android one', async () => {
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect((await send('PUT', `/v1/live-updates/${TOKEN}`, { trips: [journey] })).status).toBe(404);
    await send('PUT', `/v1/devices/${FCM}`, android);
    expect((await send('PUT', `/v1/live-activities/${ACTIVITY}`, { environment: 'production', deviceToken: FCM, ...journey })).status).toBe(400);
  });

  it('keeps FCM tokens out of the request log', async () => {
    await send('PUT', `/v1/devices/${FCM}`, android);
    await send('PUT', `/v1/live-updates/${FCM}`, { trips: [journey] });
    const log = lines.join('');
    expect(log).toContain('/v1/live-updates/:token');
    expect(log).not.toContain(FCM);
  });

  it('keeps Live Updates and Android devices in their own files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'trainy-push-android-'));
    try {
      const service = new PushService({ repository: filePushRepository(dir), clock: new TestClock('2026-12-10T12:00:00+05:30') });
      await service.registerDevice(FCM, { platform: 'android', environment: 'production', prefs: body.prefs, trips: [] });
      service.registerLiveUpdates(FCM, { trips: [journey] });
      expect(readdirSync(join(dir, 'live-updates'))).toHaveLength(1);
      const reloaded = filePushRepository(dir);
      expect(reloaded.devices.get(FCM)).toMatchObject({ token: FCM, platform: 'android' });
      expect(reloaded.liveUpdates.get(FCM)).toEqual(service.repository.liveUpdates.get(FCM));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expires Live Updates 2 days after their last update', async () => {
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    const service = new PushService({ repository: memoryPushRepository(), clock });
    await service.registerDevice(FCM, { platform: 'android', environment: 'production', prefs: body.prefs, trips: [] });
    service.registerLiveUpdates(FCM, { trips: [journey] });
    clock.advance(2 * DAY + MINUTE);
    expect(service.removeExpired()).toBe(1);
    expect(service.repository.liveUpdates.size).toBe(0);
    expect(service.repository.devices.size).toBe(1);
  });
});
