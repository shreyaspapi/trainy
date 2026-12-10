import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ErrorEnvelopeSchema } from '../../src/domain/contract.js';
import { filePushRepository, memoryPushRepository, type PushRepository } from '../../src/push/PushRepository.js';
import { PushService } from '../../src/push/PushService.js';
import { DAY, MINUTE, TestClock } from '../helpers.js';
import { createTestApp, type TestApp } from '../http/testApp.js';

const TOKEN = 'ABCDEF0123456789'.repeat(4);
const token = TOKEN.toLowerCase();
const trip = { trainNumber: '12951', date: '2026-12-10', fromCode: 'mmct', toCode: 'NDLS', pnr: '8524631907' };
const body = {
  environment: 'production',
  prefs: { platform: true, delays: true, chart: false, arrival: true },
  trips: [trip],
};

describe('push registration endpoints', () => {
  let repository: PushRepository;
  let test: TestApp;
  let lines: string[];

  beforeEach(() => {
    repository = memoryPushRepository();
    lines = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    test = createTestApp({}, { pushRepository: repository, logger }, '2026-12-10T12:00:00+05:30');
  });

  const send = async (method: 'PUT' | 'DELETE', url: string, payload?: unknown) => {
    const response = await test.app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) });
    return { status: response.statusCode, body: response.body === '' ? null : response.json() };
  };

  it('stores a device registration and answers 204', async () => {
    const response = await send('PUT', `/v1/devices/${TOKEN}`, body);
    expect(response).toEqual({ status: 204, body: null });
    expect(repository.devices.get(token)).toEqual({
      token,
      environment: 'production',
      prefs: body.prefs,
      trips: [
        {
          trainNumber: '12951',
          date: '2026-12-10',
          fromCode: 'MMCT',
          toCode: 'NDLS',
          pnr: '8524631907',
          notified: { platformFrom: null, platformTo: null, delay: 0, cancelled: false, chart: false, arrival: false, done: false },
        },
      ],
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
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
  ])('refuses %s with 400', async (_name, url, payload, message) => {
    const response = await send('PUT', url, payload);
    expect(response).toEqual({ status: 400, body: { error: { code: 'bad_request', message } } });
    ErrorEnvelopeSchema.parse(response.body);
    expect(repository.devices.size).toBe(0);
  });

  it('stores and deletes a Live Activity', async () => {
    const activity = 'f'.repeat(160);
    const payload = { environment: 'sandbox', trainNumber: '12951', date: '2026-12-10', fromCode: 'MMCT', toCode: 'NDLS' };
    expect(await send('PUT', `/v1/live-activities/${activity}`, payload)).toEqual({ status: 204, body: null });
    expect(repository.liveActivities.get(activity)).toEqual({
      token: activity,
      environment: 'sandbox',
      trainNumber: '12951',
      date: '2026-12-10',
      fromCode: 'MMCT',
      toCode: 'NDLS',
      createdAt: '2026-12-10T12:00:00+05:30',
      updatedAt: '2026-12-10T12:00:00+05:30',
      lastSent: null,
    });
    expect((await send('PUT', `/v1/live-activities/${activity}`, { ...payload, trainNumber: 'x' })).status).toBe(400);
    expect((await send('PUT', `/v1/live-activities/${activity}`, { ...payload, environment: undefined })).status).toBe(400);
    expect(await send('DELETE', `/v1/live-activities/${activity}`)).toEqual({ status: 204, body: null });
    expect(repository.liveActivities.get(activity)).toBeNull();
    expect((await send('DELETE', `/v1/live-activities/${activity}`)).status).toBe(204);
  });

  it('keeps tokens and PNRs out of the request log', async () => {
    await send('PUT', `/v1/devices/${TOKEN}`, body);
    await send('PUT', `/v1/live-activities/${TOKEN}`, { environment: 'sandbox', trainNumber: '12951', date: '2026-12-10', fromCode: 'MMCT', toCode: 'NDLS' });
    const log = lines.join('');
    expect(log).toContain('/v1/devices/:token');
    expect(log).toContain('/v1/live-activities/:token');
    expect(log.toLowerCase()).not.toContain(token);
    expect(log).not.toContain('8524631907');
  });
});

describe('PushService', () => {
  const NOW = '2026-12-10T12:00:00+05:30';
  const input = { environment: 'production' as const, prefs: { platform: true, delays: true, chart: true, arrival: true }, trips: [{ ...trip, fromCode: 'MMCT' }] };

  it('keeps what was sent for trips that stay when the registration is replaced', () => {
    const clock = new TestClock(NOW);
    const service = new PushService({ repository: memoryPushRepository(), clock });
    service.registerDevice(token, input);
    const stored = service.repository.devices.get(token)!;
    stored.trips[0]!.notified = { ...stored.trips[0]!.notified, platformFrom: '5', delay: 20, chart: true };
    service.repository.devices.put(stored);

    const other = { trainNumber: '12002', date: '2026-12-11', fromCode: 'NDLS', toCode: 'RKMP', pnr: null };
    service.registerDevice(token, { ...input, trips: [other, { ...trip, fromCode: 'MMCT' }] });
    const [added, kept] = service.repository.devices.get(token)!.trips;
    expect(added?.notified).toMatchObject({ platformFrom: null, delay: 0, chart: false });
    expect(kept?.notified).toMatchObject({ platformFrom: '5', delay: 20, chart: true });

    // A different PNR on the same trip has its own chart to announce.
    service.registerDevice(token, { ...input, trips: [{ ...trip, fromCode: 'MMCT', pnr: '1234567890' }] });
    expect(service.repository.devices.get(token)!.trips[0]!.notified).toMatchObject({ platformFrom: '5', chart: false });
  });

  it('removes devices not updated for 30 days and Live Activities after 2 days', () => {
    const clock = new TestClock(NOW);
    const service = new PushService({ repository: memoryPushRepository(), clock });
    service.registerDevice(token, input);
    service.registerLiveActivity('e'.repeat(64), { ...trip, fromCode: 'MMCT', environment: 'production' });
    clock.advance(2 * DAY + MINUTE);
    expect(service.removeExpired()).toBe(1);
    expect(service.repository.liveActivities.size).toBe(0);
    clock.advance(28 * DAY);
    expect(service.removeExpired()).toBe(1);
    expect(service.repository.devices.size).toBe(0);
  });

  it('refuses new registrations when full', () => {
    const service = new PushService({ repository: memoryPushRepository(), clock: new TestClock(NOW), maxRecords: 1 });
    service.registerDevice(token, input);
    service.registerDevice(token, input);
    expect(() => service.registerDevice('1'.repeat(64), input)).toThrow(/Too many devices/);
  });
});

describe('filePushRepository', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-push-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps one file per record, named without the token, and loads them again', () => {
    const service = new PushService({ repository: filePushRepository(dir), clock: new TestClock('2026-12-10T12:00:00+05:30') });
    service.registerDevice(token, { environment: 'production', prefs: { platform: true, delays: true, chart: true, arrival: true }, trips: [{ ...trip, fromCode: 'MMCT' }] });
    service.registerLiveActivity('e'.repeat(64), { ...trip, fromCode: 'MMCT', environment: 'sandbox' });

    const names = readdirSync(join(dir, 'devices'));
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^[0-9a-f]{64}\.json$/);
    expect(names[0]).not.toContain(token);
    expect(JSON.parse(readFileSync(join(dir, 'devices', names[0]!), 'utf8')).token).toBe(token);

    const reloaded = filePushRepository(dir);
    expect(reloaded.devices.get(token)).toEqual(service.repository.devices.get(token));
    expect(reloaded.liveActivities.get('e'.repeat(64))).toEqual(service.repository.liveActivities.get('e'.repeat(64)));

    reloaded.devices.delete(token);
    expect(readdirSync(join(dir, 'devices'))).toEqual([]);
  });
});
