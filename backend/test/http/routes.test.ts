/** Every route through `app.inject`, on the sample provider: happy path, validation, not found, envelope. */
import { pino } from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryAccountRepository } from '../../src/accounts/AccountRepository.js';
import { AccountService } from '../../src/accounts/AccountService.js';
import {
  CreatedShareSchema,
  SharePassportSchema,
  ErrorEnvelopeSchema,
  HealthSchema,
  MetaSchema,
  RunningTrainSchema,
  ShareSchema,
  StationStatsSchema,
  envelopeOf,
} from '../../src/domain/contract.js';
import { buildApp } from '../../src/http/app.js';
import type { RailService } from '../../src/services/RailService.js';
import { MemoryShareRepository } from '../../src/shares/ShareRepository.js';
import { ShareService } from '../../src/shares/ShareService.js';
import { MemoryStationStatsRepository } from '../../src/stats/StationStatsRepository.js';
import { SECOND, TestClock } from '../helpers.js';
import { NOW, createTestApp, type TestApp } from './testApp.js';

let current: TestApp | undefined;

function start(...args: Parameters<typeof createTestApp>): TestApp {
  current = createTestApp(...args);
  return current;
}

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

/** Asserts the error envelope and returns the message. */
function expectError(response: { status: number; body: any }, status: number, code: string): string {
  expect(response.status).toBe(status);
  expect(ErrorEnvelopeSchema.parse(response.body)).toEqual(response.body);
  expect(response.body.error.code).toBe(code);
  // A plain sentence, safe to show in the app.
  expect(response.body.error.message).toMatch(/^[A-Z].*\.$/);
  return response.body.error.message;
}

const freshMeta = { source: 'sample', fetchedAt: NOW, readingAt: NOW, cached: false, stale: false };

describe('GET /health', () => {
  it('reports status, provider and budget, without an envelope', async () => {
    const { get } = start();
    const response = await get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      provider: 'sample',
      budget: { used: 0, limit: 100_000 },
      providers: [{ name: 'sample', budget: null, circuit: 'closed' }],
    });
    expect(HealthSchema.parse(response.body)).toEqual(response.body);
  });

  it('reflects the configured budget', async () => {
    const { get } = start({ RAILRADAR_MONTHLY_BUDGET: '42' });
    expect((await get('/health')).body.budget).toEqual({ used: 0, limit: 42 });
  });
});

describe('success envelope', () => {
  it('wraps data with source, fetch time and cache flags', async () => {
    const { get, clock } = start();
    const first = await get('/v1/trains/12951/punctuality');
    expect(first.status).toBe(200);
    expect(Object.keys(first.body).sort()).toEqual(['data', 'meta']);
    expect(first.body.meta).toEqual(freshMeta);
    expect(MetaSchema.parse(first.body.meta)).toEqual(first.body.meta);

    clock.advance(10 * SECOND);
    const second = await get('/v1/trains/12951/punctuality');
    expect(second.body.meta).toEqual({ ...freshMeta, cached: true });
    expect(second.body.data).toEqual(first.body.data);
  });

  it('answers JSON', async () => {
    const { app } = start();
    const response = await app.inject({ method: 'GET', url: '/v1/trains/12951' });
    expect(response.headers['content-type']).toContain('application/json');
  });
});

describe('GET /v1/trains/search', () => {
  it('finds trains', async () => {
    const { get } = start();
    const response = await get('/v1/trains/search?q=mumbai%20raj');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [
        { number: '12951', name: 'Mumbai Rajdhani' },
        { number: '12952', name: 'Mumbai Rajdhani' },
      ],
      meta: freshMeta,
    });
  });

  it('returns an empty list when nothing matches', async () => {
    const { get } = start();
    expect((await get('/v1/trains/search?q=zzzz')).body.data).toEqual([]);
  });

  it.each(['/v1/trains/search', '/v1/trains/search?q=', '/v1/trains/search?q=a', '/v1/trains/search?q=%20a%20', `/v1/trains/search?q=${'x'.repeat(51)}`])(
    'rejects %s',
    async (path) => {
      const { get } = start();
      expectError(await get(path), 400, 'bad_request');
    },
  );

  it('explains what is wrong', async () => {
    const { get } = start();
    expect(expectError(await get('/v1/trains/search?q=a'), 400, 'bad_request')).toBe('The search text q must be at least 2 characters.');
    expect(expectError(await get('/v1/trains/search'), 400, 'bad_request')).toBe('The search text q is required.');
  });
});

describe('GET /v1/stations/search', () => {
  it('finds stations by code or name', async () => {
    const { get } = start();
    const response = await get('/v1/stations/search?q=NDLS');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ code: 'NDLS', name: 'New Delhi' }]);
    expect(response.body.meta).toEqual(freshMeta);
    expect((await get('/v1/stations/search?q=howrah')).body.data).toEqual([{ code: 'HWH', name: 'Howrah Jn' }]);
  });

  it('rejects a query shorter than 2 characters', async () => {
    const { get } = start();
    expectError(await get('/v1/stations/search?q=n'), 400, 'bad_request');
  });
});

describe('GET /v1/trains/running', () => {
  it('lists only recently observed runs, once each, without ticket or route data', async () => {
    const { get, clock } = start();
    const path = '/v1/trains/running';
    expect((await get(path)).body.data).toEqual([]);
    await get('/v1/trains/12951');
    await get('/v1/trains/12951');
    await get('/v1/trains/12951?date=2026-12-10');
    const { body } = await get(path);
    expect(envelopeOf(RunningTrainSchema.array()).parse(body)).toEqual(body);
    expect(body.data).toMatchObject([{ number: '12951', date: '2026-12-09', live: { nextStationCode: 'RTM' } }]);
    clock.advance(20 * 60 * SECOND);
    expect((await get(path)).body.data).toEqual([]);
  });
});

describe('GET /v1/trains/:number', () => {
  it('returns the merged train', async () => {
    const { get } = start();
    const response = await get('/v1/trains/12951');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual(freshMeta);
    expect(Object.keys(response.body.data)).toEqual([
      'number', 'name', 'date', 'from', 'to', 'distanceKm', 'durationMinutes', 'stops', 'route', 'live', 'formation',
    ]);
    expect(response.body.data).toMatchObject({ number: '12951', date: '2026-12-09', live: { status: 'running', nextStationCode: 'RTM' } });
    expect(response.body.data.stops).toHaveLength(7);
  });

  it('accepts a journey date', async () => {
    const { get } = start();
    const response = await get('/v1/trains/12951?date=2026-12-10');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ date: '2026-12-10', live: null });
  });

  it.each([
    ['/v1/trains/1295', 'The train number must be exactly 5 digits.'],
    ['/v1/trains/129510', 'The train number must be exactly 5 digits.'],
    ['/v1/trains/abcde', 'The train number must be exactly 5 digits.'],
    ['/v1/trains/12951?date=09-12-2026', 'The date must be a real calendar date written as YYYY-MM-DD.'],
    ['/v1/trains/12951?date=2026-02-30', 'The date must be a real calendar date written as YYYY-MM-DD.'],
    ['/v1/trains/12951?date=2026-12-09&date=2026-12-10', 'The date must be written as YYYY-MM-DD.'],
  ])('rejects %s', async (path, message) => {
    const { get } = start();
    expect(expectError(await get(path), 400, 'bad_request')).toBe(message);
  });

  it('answers not found for an unknown train', async () => {
    const { get } = start();
    expect(expectError(await get('/v1/trains/99999'), 404, 'not_found')).toBe('That train was not found.');
  });
});

describe('GET /v1/trains/:number/punctuality', () => {
  it('returns punctuality figures', async () => {
    const { get } = start();
    const response = await get('/v1/trains/12628/punctuality');
    expect(response.status).toBe(200);
    expect(Object.keys(response.body.data)).toEqual(['averageDelayMinutes', 'onTimePercent', 'stations', 'recentRuns', 'disruptions']);
    expect(response.body.data).toMatchObject({ averageDelayMinutes: 41, onTimePercent: 48, disruptions: [{ title: 'Diverted' }] });
  });

  it('validates the train number and answers not found for unknown trains', async () => {
    const { get } = start();
    expectError(await get('/v1/trains/12/punctuality'), 400, 'bad_request');
    expectError(await get('/v1/trains/99999/punctuality'), 404, 'not_found');
  });
});

describe('GET /v1/pnr/:pnr', () => {
  it('returns the PNR status', async () => {
    const { get } = start();
    const response = await get('/v1/pnr/2457719036');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual(freshMeta);
    expect(Object.keys(response.body.data)).toEqual([
      'pnr', 'trainNumber', 'trainName', 'date', 'from', 'to', 'boarding', 'classCode', 'className', 'chartPrepared', 'fare', 'passengers', 'confirmationChance',
    ]);
    // No confirmation chance unless PNR_PREDICTION=on.
    expect(response.body.data).toMatchObject({ pnr: '2457719036', trainNumber: '12628', confirmationChance: null });
  });

  it('adds the confirmation chance with PNR_PREDICTION=on', async () => {
    const { get } = start({ PNR_PREDICTION: 'on' });
    expect((await get('/v1/pnr/2457719036')).body.data).toMatchObject({ confirmationChance: 0.82 });
  });

  it.each(['/v1/pnr/123', '/v1/pnr/85246319070', '/v1/pnr/85246319O7', '/v1/pnr/8524-631907'])('rejects %s', async (path) => {
    const { get } = start();
    expect(expectError(await get(path), 400, 'bad_request')).toBe('The PNR must be exactly 10 digits.');
  });

  it('answers not found for an unknown PNR', async () => {
    const { get } = start();
    expectError(await get('/v1/pnr/1111111111'), 404, 'not_found');
  });

  it('never writes a full PNR to the log', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) });
    const { get } = start({}, { logger });
    await get('/v1/pnr/8524631907');
    await get('/v1/pnr/1111111111');
    await get('/v1/pnr/123');

    const log = lines.join('');
    expect(log).toContain('/v1/pnr/*******907');
    expect(log).toContain('/v1/pnr/*******111');
    expect(log).not.toContain('8524631907');
    expect(log).not.toContain('1111111111');
  });
});

describe('GET /v1/stations/:code/board', () => {
  it('defaults to departures in the next 4 hours', async () => {
    const { get } = start();
    const response = await get('/v1/stations/NDLS/board');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual(freshMeta);
    expect(response.body.data.station).toEqual({ code: 'NDLS', name: 'New Delhi' });
    expect(response.body.data.rows).toHaveLength(6);
    expect(Object.keys(response.body.data.rows[0])).toEqual([
      'trainNumber', 'trainName', 'scheduledTime', 'expectedTime', 'delayMinutes', 'platform', 'origin', 'destination', 'status',
    ]);
    expect(response.body.data.rows[1]).toEqual({
      trainNumber: '12302',
      trainName: 'Howrah Rajdhani',
      scheduledTime: '2026-12-09T22:34:00+05:30',
      expectedTime: '2026-12-09T22:34:00+05:30',
      delayMinutes: 0,
      platform: '9',
      origin: { code: 'NDLS', name: 'New Delhi' },
      destination: { code: 'HWH', name: 'Howrah Jn' },
      status: 'on_time',
    });
  });

  it('accepts type and hours, and a lower-case station code', async () => {
    const { get } = start();
    const arrivals = await get('/v1/stations/mmct/board?type=arrivals&hours=2');
    expect(arrivals.status).toBe(200);
    expect(arrivals.body.data.station.code).toBe('MMCT');
    expect(arrivals.body.data.rows.map((row: any) => row.trainNumber)).toEqual(['12952', '12010', '12904', '22210']);
    expect((await get('/v1/stations/MMCT/board?hours=8')).body.data.rows).toHaveLength(6);
  });

  it.each([
    ['/v1/stations/NDLS/board?type=sideways', 'The type must be departures or arrivals.'],
    ['/v1/stations/NDLS/board?hours=3', 'The hours must be 2, 4 or 8.'],
    ['/v1/stations/NDLS/board?hours=four', 'The hours must be 2, 4 or 8.'],
    ['/v1/stations/NEW%20DELHI/board', 'The station code must be 1 to 10 letters or digits.'],
    ['/v1/stations/ABCDEFGHIJK/board', 'The station code must be 1 to 10 letters or digits.'],
  ])('rejects %s', async (path, message) => {
    const { get } = start();
    expect(expectError(await get(path), 400, 'bad_request')).toBe(message);
  });

  it('answers not found for an unknown station', async () => {
    const { get } = start();
    expect(expectError(await get('/v1/stations/XYZ/board'), 404, 'not_found')).toBe('That station was not found.');
  });
});

describe('GET /v1/stations/stats', () => {
  const seededRepository = () => {
    const repository = new MemoryStationStatsRepository();
    const at = Date.parse(NOW) - 30 * 60 * SECOND;
    repository.save({
      observations: ['12001', '12002', '12003'].map((trainNumber, index) => ({
        station: 'NDLS',
        trainNumber,
        date: '2026-12-09',
        kind: 'dep' as const,
        delayMinutes: index * 30,
        cancelled: false,
        at,
      })),
      stations: { NDLS: { name: 'New Delhi', lat: 28.64, lon: 77.22 } },
    });
    return repository;
  };

  it('defaults to the last 3 hours in every region', async () => {
    const { get } = start({}, { stationStatsRepository: seededRepository() });
    const response = await get('/v1/stations/stats');
    expect(response.status).toBe(200);
    expect(envelopeOf(StationStatsSchema).parse(response.body)).toEqual(response.body);
    expect(response.body).toEqual({
      data: {
        window: '3h',
        region: 'all',
        generatedAt: NOW,
        stations: [
          {
            code: 'NDLS',
            name: 'New Delhi',
            region: 'north',
            lat: 28.64,
            lon: 77.22,
            departures: { count: 3, onTimePercent: 33, averageDelayMinutes: 30, cancelledPercent: 0 },
            arrivals: null,
            severity: 'major',
          },
        ],
      },
      meta: freshMeta,
    });
  });

  it('takes a window and a region', async () => {
    const { get } = start({}, { stationStatsRepository: seededRepository() });
    expect((await get('/v1/stations/stats?window=today&region=north')).body.data).toMatchObject({ window: 'today', region: 'north', stations: [{ code: 'NDLS' }] });
    expect((await get('/v1/stations/stats?region=south')).body.data.stations).toEqual([]);
  });

  it('makes no upstream request and starts empty', async () => {
    const { get } = start();
    const response = await get('/v1/stations/stats');
    expect(response.body.data.stations).toEqual([]);
    expect(response.body.meta.cached).toBe(false);
  });

  it.each([
    ['/v1/stations/stats?window=1h', 'The window must be 3h or today.'],
    ['/v1/stations/stats?region=everywhere', 'The region must be all, north, west, south, east, central or northeast.'],
  ])('rejects %s', async (path, message) => {
    const { get } = start();
    expect(expectError(await get(path), 400, 'bad_request')).toBe(message);
  });
});

describe('GET /v1/trains/between', () => {
  it('lists trains between two stations on a date', async () => {
    const { get } = start();
    const response = await get('/v1/trains/between?from=ndls&to=MMCT&date=2026-12-09');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual(freshMeta);
    expect(response.body.data.map((train: any) => train.number)).toEqual(['12904', '12952', '12954', '22210']);
    expect(Object.keys(response.body.data[0])).toEqual([
      'number', 'name', 'startDate', 'departure', 'arrival', 'durationMinutes', 'averageDelayMinutes', 'classes',
    ]);
  });

  it('defaults the date to today in IST', async () => {
    // 22:10 IST on the 9th is 16:40 UTC on the 9th; at 01:00 IST on the 10th UTC still says the 9th.
    const { get } = start({}, {}, '2026-12-10T01:00:00+05:30');
    const response = await get('/v1/trains/between?from=NDLS&to=HWH');
    expect(response.body.data[0].departure).toBe('2026-12-10T12:40:00+05:30');
  });

  it.each([
    ['/v1/trains/between', 'The from station is required.'],
    ['/v1/trains/between?from=MMCT', 'The to station is required.'],
    ['/v1/trains/between?from=MMCT&to=MMCT', 'The from and to stations must be different.'],
    ['/v1/trains/between?from=MMCT&to=mmct', 'The from and to stations must be different.'],
    ['/v1/trains/between?from=MM-CT&to=NDLS', 'The from station must be 1 to 10 letters or digits.'],
    ['/v1/trains/between?from=MMCT&to=NDLS&date=tomorrow', 'The date must be a real calendar date written as YYYY-MM-DD.'],
  ])('rejects %s', async (path, message) => {
    const { get } = start();
    expect(expectError(await get(path), 400, 'bad_request')).toBe(message);
  });

  it('answers not found for an unknown station and an empty list for an unserved pair', async () => {
    const { get } = start();
    expectError(await get('/v1/trains/between?from=MMCT&to=XYZ'), 404, 'not_found');
    const unserved = await get('/v1/trains/between?from=MMCT&to=SBC');
    expect(unserved.status).toBe(200);
    expect(unserved.body.data).toEqual([]);
  });
});

describe('shares', () => {
  const rajdhani = { trainNumber: '12952', date: '2026-12-09', fromCode: 'NDLS', toCode: 'MMCT' };
  const shatabdi = { trainNumber: '12002', date: '2026-12-11', fromCode: 'NDLS', toCode: 'RKMP' };
  const share = { name: 'Aarav', trips: [rajdhani] };
  const post = (app: TestApp['app'], payload: unknown) => app.inject({ method: 'POST', url: '/v1/shares', payload: payload as object });
  const put = (app: TestApp['app'], code: string, key: string | undefined, payload: unknown) =>
    app.inject({ method: 'PUT', url: `/v1/shares/${code}`, payload: payload as object, headers: key ? { 'x-share-key': key } : {} });
  const remove = (app: TestApp['app'], code: string, key?: string) =>
    app.inject({ method: 'DELETE', url: `/v1/shares/${code}`, headers: key ? { 'x-share-key': key } : {} });
  const error = (response: { statusCode: number; json: () => unknown }, status: number, code: string) =>
    expectError({ status: response.statusCode, body: response.json() as never }, status, code);

  it('creates, fetches, updates and deletes a share', async () => {
    const { app, get, clock } = start();
    const created = await post(app, share);
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.meta).toEqual(freshMeta);
    const { key, ...data } = body.data;
    expect(data).toEqual({ code: data.code, ...share, createdAt: NOW, updatedAt: NOW, passport: null });
    expect(Object.keys(body.data)).toEqual(['code', 'name', 'trips', 'createdAt', 'updatedAt', 'passport', 'key']);
    expect(data.code).toMatch(/^[2-9A-HJ-NP-Z]{6}$/);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const fetched = await get(`/v1/shares/${data.code}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data).toEqual(data);
    // Codes are case-insensitive for whoever types one in.
    expect((await get(`/v1/shares/${data.code.toLowerCase()}`)).body.data).toEqual(data);

    clock.set('2026-12-09T12:00:00+05:30');
    const updated = await put(app, data.code, key, { name: 'Aarav', trips: [shatabdi, rajdhani] });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data).toEqual({ ...data, trips: [rajdhani, shatabdi], updatedAt: '2026-12-09T12:00:00+05:30' });
    expect((await get(`/v1/shares/${data.code}`)).body.data.trips).toEqual([rajdhani, shatabdi]);

    const deleted = await remove(app, data.code, key);
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');
    expectError(await get(`/v1/shares/${data.code}`), 404, 'not_found');
  });

  it('only lets the key holder change or delete a share', async () => {
    const { app, get } = start();
    const mine = (await post(app, share)).json().data;
    const theirs = (await post(app, share)).json().data;

    error(await put(app, mine.code, theirs.key, share), 404, 'not_found');
    error(await remove(app, mine.code, theirs.key), 404, 'not_found');
    expect(error(await put(app, mine.code, undefined, share), 400, 'bad_request')).toBe('The share key is required.');
    expect(error(await remove(app, mine.code, 'short'), 400, 'bad_request')).toBe('The share key is not valid.');
    expect((await get(`/v1/shares/${mine.code}`)).status).toBe(200);
  });

  it('makes friends both ways: the owner of a code learns who added it', async () => {
    const { app } = start();
    const aarav = (await post(app, share)).json().data;
    const priya = (await post(app, { name: 'Priya', trips: [] })).json().data;
    const follow = (method: 'PUT' | 'DELETE', code: string, friend: string, key?: string) =>
      app.inject({ method, url: `/v1/shares/${code}/follows/${friend}`, headers: key ? { 'x-share-key': key } : {} });
    const followers = (code: string, key?: string) =>
      app.inject({ method: 'GET', url: `/v1/shares/${code}/followers`, headers: key ? { 'x-share-key': key } : {} });

    expect((await follow('PUT', priya.code.toLowerCase(), aarav.code, priya.key)).statusCode).toBe(204);
    const listed = await followers(aarav.code, aarav.key);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().data).toEqual({ followers: [priya.code] });
    expect(listed.json().meta).toEqual(freshMeta);

    error(await followers(aarav.code, priya.key), 404, 'not_found');
    error(await followers(aarav.code), 400, 'bad_request');
    error(await follow('PUT', priya.code, aarav.code, aarav.key), 404, 'not_found');
    error(await follow('PUT', priya.code, 'ABC', priya.key), 400, 'bad_request');
    error(await follow('PUT', priya.code, priya.code, priya.key), 400, 'bad_request');

    expect((await follow('DELETE', priya.code, aarav.code, priya.key)).statusCode).toBe(204);
    expect((await followers(aarav.code, aarav.key)).json().data).toEqual({ followers: [] });

    // The owner can take a follower off too.
    await follow('PUT', priya.code, aarav.code, priya.key);
    const drop = (key?: string) =>
      app.inject({ method: 'DELETE', url: `/v1/shares/${aarav.code}/followers/${priya.code}`, headers: key ? { 'x-share-key': key } : {} });
    error(await drop(priya.key), 404, 'not_found');
    expect((await drop(aarav.key)).statusCode).toBe(204);
    expect((await followers(aarav.code, aarav.key)).json().data).toEqual({ followers: [] });
  });

  describe('passports and hidden friends', () => {
    const passport = {
      updatedAt: '2026-12-09T16:30:00Z',
      firstTrip: '2024-03-02',
      periods: [{ key: 'all', trips: 3, distanceKm: 2772, minutes: 1864, stations: 4, states: 3, overnight: 2, delayedTrips: 1, delayMinutes: 6, knownDelays: 3 }],
      stationCodes: ['mmct', 'NDLS'],
      recent: [{ month: '2026-11', trainNumber: '12951', trainName: 'Mumbai Rajdhani', fromCode: 'MMCT', toCode: 'ndls', delayMinutes: 6, cancelled: false, extra: 1 }],
    };
    const stored = {
      ...passport,
      updatedAt: '2026-12-09T22:00:00+05:30',
      stationCodes: ['MMCT', 'NDLS'],
      recent: [{ month: '2026-11', trainNumber: '12951', trainName: 'Mumbai Rajdhani', fromCode: 'MMCT', toCode: 'NDLS', delayMinutes: 6, cancelled: false }],
    };
    const read = (app: TestApp['app'], code: string, viewer?: { code: string; key: string }) =>
      app.inject({ method: 'GET', url: `/v1/shares/${code}`, headers: viewer ? { 'x-viewer-code': viewer.code, 'x-viewer-key': viewer.key } : {} });
    const hiddenRoute = (app: TestApp['app'], method: 'PUT' | 'DELETE' | 'GET', code: string, friend: string | null, key?: string) =>
      app.inject({ method, url: `/v1/shares/${code}/hidden${friend ? `/${friend}` : ''}`, headers: key ? { 'x-share-key': key } : {} });

    it('uploads a passport, keeps it when an update leaves it out and clears it with null', async () => {
      const { app } = start();
      const created = await post(app, { ...share, passport });
      expect(created.statusCode).toBe(201);
      const { code, key } = created.json().data;
      expect(created.json().data.passport).toEqual(stored);
      expect(CreatedShareSchema.parse(created.json().data)).toBeDefined();

      const kept = await put(app, code, key, share);
      expect(kept.json().data.passport).toEqual(stored);
      const cleared = await put(app, code, key, { ...share, passport: null });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json().data.passport).toBeNull();
      expect((await read(app, code, { code, key })).json().data.passport).toBeNull();
    });

    it('keeps the leaderboard opt-out only when it is true, and shows it to friends', async () => {
      const { app } = start();
      const aarav = (await post(app, { ...share, passport: { ...passport, hideFromLeaderboards: true } })).json().data;
      expect(aarav.passport).toEqual({ ...stored, hideFromLeaderboards: true });
      const priya = (await post(app, share)).json().data;
      const asFriend = (await read(app, aarav.code, { code: priya.code, key: priya.key })).json().data;
      expect(asFriend.passport).toEqual({ ...stored, hideFromLeaderboards: true });
      expect(SharePassportSchema.parse(asFriend.passport)).toBeDefined();

      // false is the same as leaving it out: on the leaderboard, no field.
      const back = await put(app, aarav.code, aarav.key, { ...share, passport: { ...passport, hideFromLeaderboards: false } });
      expect(back.statusCode).toBe(200);
      expect(back.json().data.passport).toEqual(stored);
      expect(back.json().data.passport).not.toHaveProperty('hideFromLeaderboards');
    });

    it('shows the passport only to a reader who proves their own share', async () => {
      const { app } = start();
      const aarav = (await post(app, { ...share, passport })).json().data;
      const priya = (await post(app, { name: 'Priya', trips: [] })).json().data;

      const asFriend = await read(app, aarav.code, { code: priya.code.toLowerCase(), key: priya.key });
      expect(asFriend.statusCode).toBe(200);
      expect(asFriend.json().data).toMatchObject({ trips: share.trips, passport: stored });
      expect(asFriend.json().meta).toEqual(freshMeta);
      expect(envelopeOf(ShareSchema).parse(asFriend.json())).toEqual(asFriend.json());

      const anonymous = await read(app, aarav.code);
      expect(anonymous.json().data).toMatchObject({ trips: share.trips, passport: null });
      // A bad or malformed viewer key is treated as anonymous, never refused.
      for (const viewer of [{ code: priya.code, key: aarav.key }, { code: priya.code, key: 'short' }, { code: 'nope', key: priya.key }]) {
        const response = await read(app, aarav.code, viewer);
        expect(response.statusCode).toBe(200);
        expect(response.json().data).toMatchObject({ trips: share.trips, passport: null });
      }
      // Only one of the two headers: anonymous.
      const half = await app.inject({ method: 'GET', url: `/v1/shares/${aarav.code}`, headers: { 'x-viewer-code': priya.code } });
      expect(half.json().data.passport).toBeNull();
    });

    it('hides trips and passport from one friend, with routes only the owner can use', async () => {
      const { app } = start();
      const aarav = (await post(app, { ...share, passport })).json().data;
      const priya = (await post(app, { name: 'Priya', trips: [] })).json().data;

      error(await hiddenRoute(app, 'PUT', aarav.code, priya.code), 400, 'bad_request');
      error(await hiddenRoute(app, 'PUT', aarav.code, priya.code, priya.key), 404, 'not_found');
      error(await hiddenRoute(app, 'GET', aarav.code, null, priya.key), 404, 'not_found');
      error(await hiddenRoute(app, 'DELETE', aarav.code, priya.code, priya.key), 404, 'not_found');
      error(await hiddenRoute(app, 'PUT', aarav.code, aarav.code, aarav.key), 400, 'bad_request');
      error(await hiddenRoute(app, 'PUT', aarav.code, 'ABC', aarav.key), 400, 'bad_request');

      const hide = await hiddenRoute(app, 'PUT', aarav.code, priya.code.toLowerCase(), aarav.key);
      expect(hide.statusCode).toBe(204);
      expect(hide.body).toBe('');
      expect((await hiddenRoute(app, 'PUT', aarav.code, priya.code, aarav.key)).statusCode).toBe(204);
      const listed = await hiddenRoute(app, 'GET', aarav.code, null, aarav.key);
      expect(listed.json()).toEqual({ data: { hidden: [priya.code] }, meta: freshMeta });

      const asPriya = (await read(app, aarav.code, { code: priya.code, key: priya.key })).json().data;
      expect(asPriya).toEqual({ code: aarav.code, name: 'Aarav', trips: [], createdAt: NOW, updatedAt: NOW, passport: null });
      expect((await read(app, aarav.code)).json().data.trips).toEqual(share.trips);

      expect((await hiddenRoute(app, 'DELETE', aarav.code, priya.code, aarav.key)).statusCode).toBe(204);
      expect((await hiddenRoute(app, 'DELETE', aarav.code, priya.code, aarav.key)).statusCode).toBe(204);
      expect((await hiddenRoute(app, 'GET', aarav.code, null, aarav.key)).json().data).toEqual({ hidden: [] });
      expect((await read(app, aarav.code, { code: priya.code, key: priya.key })).json().data.passport).toEqual(stored);
    });

    it.each([
      ['a passport that is not an object', 'yes'],
      ['a negative count', { ...passport, periods: [{ ...passport.periods[0], trips: -1 }] }],
      ['a bad period key', { ...passport, periods: [{ ...passport.periods[0], key: 'last-year' }] }],
      ['31 periods', { ...passport, periods: Array(31).fill(passport.periods[0]) }],
      ['13 recent journeys', { ...passport, recent: Array(13).fill(passport.recent[0]) }],
      ['a bad month', { ...passport, recent: [{ ...passport.recent[0], month: '2026-13' }] }],
      ['a bad station code', { ...passport, stationCodes: ['NEW DELHI'] }],
      ['a missing timestamp', { ...passport, updatedAt: undefined }],
      ['an impossible first trip', { ...passport, firstTrip: '2026-02-30' }],
    ])('rejects %s', async (_name, value) => {
      const { app } = start();
      expect(error(await post(app, { ...share, passport: value }), 400, 'bad_request')).toBe('The passport is not valid.');
    });

    it('accepts a full passport within the body limit', async () => {
      const { app } = start();
      const codes = Array.from({ length: 1000 }, (_, index) => `ST${String(index).padStart(8, '0')}`);
      const full = { ...passport, stationCodes: codes, periods: Array(30).fill(passport.periods[0]), recent: Array(12).fill(passport.recent[0]) };
      const created = await post(app, { ...share, passport: full });
      expect(created.statusCode).toBe(201);
      expect(created.json().data.passport.stationCodes).toHaveLength(1000);
    });
  });

  it('normalises the input', async () => {
    const { app } = start();
    const created = await post(app, { name: '  Aarav  ', trips: [{ ...rajdhani, fromCode: 'ndls', toCode: 'mmct', extra: 'ignored' }], extra: 1 });
    expect(created.statusCode).toBe(201);
    expect(created.json().data).toMatchObject({ name: 'Aarav', trips: [rajdhani] });
    expect(created.json().data).not.toHaveProperty('extra');
  });

  it('accepts a 40-character name, names in any script and an empty list of trains', async () => {
    const { app } = start();
    expect((await post(app, { ...share, name: 'A'.repeat(40) })).statusCode).toBe(201);
    expect((await post(app, { ...share, name: 'आरव शर्मा' })).json().data.name).toBe('आरव शर्मा');
    expect((await post(app, { name: 'Aarav', trips: [] })).json().data.trips).toEqual([]);
  });

  it('leaves out trips that are already over', async () => {
    const { app } = start();
    const created = await post(app, { name: 'Aarav', trips: [{ ...rajdhani, date: '2026-11-01' }, rajdhani] });
    expect(created.json().data.trips).toEqual([rajdhani]);
  });

  it.each([
    ['a missing name', { name: undefined }, 'A name is required.'],
    ['a blank name', { name: '   ' }, 'A name is required.'],
    ['a name over 40 characters', { name: 'A'.repeat(41) }, 'The name must be at most 40 characters.'],
    ['a name that is not text', { name: 42 }, 'A name is required.'],
    ['control characters in the name', { name: 'Aa\u0000rav' }, 'The name contains characters that are not allowed.'],
    ['missing trips', { trips: undefined }, 'The trips must be a list.'],
    ['trips that are not a list', { trips: rajdhani }, 'The trips must be a list.'],
    ['a trip that is not an object', { trips: ['12952'] }, 'Each trip must be an object.'],
    ['more than 20 trips', { trips: Array(21).fill(rajdhani) }, 'At most 20 trains can be shared.'],
    ['a 4-digit train number', { trips: [{ ...rajdhani, trainNumber: '1295' }] }, 'The train number must be exactly 5 digits.'],
    ['a numeric train number', { trips: [{ ...rajdhani, trainNumber: 12952 }] }, 'A train number is required.'],
    ['an impossible date', { trips: [{ ...rajdhani, date: '2026-02-30' }] }, 'The date must be a real calendar date written as YYYY-MM-DD.'],
    ['a missing date', { trips: [{ ...rajdhani, date: undefined }] }, 'The date must be written as YYYY-MM-DD.'],
    ['a journey years ahead', { trips: [{ ...rajdhani, date: '2028-01-01' }] }, 'That journey is too far in the future to share.'],
    ['a bad station code', { trips: [{ ...rajdhani, fromCode: 'NEW DELHI' }] }, 'The fromCode station must be 1 to 10 letters or digits.'],
    ['a missing station code', { trips: [{ ...rajdhani, toCode: undefined }] }, 'The toCode station is required.'],
  ])('rejects %s', async (_name, change, message) => {
    const { app } = start();
    expect(error(await post(app, { ...share, ...change }), 400, 'bad_request')).toBe(message);
  });

  it('rejects bodies that are not a JSON object', async () => {
    const { app } = start();
    const malformed = await app.inject({ method: 'POST', url: '/v1/shares', payload: '{"name": ', headers: { 'content-type': 'application/json' } });
    expect(error(malformed, 400, 'bad_request')).toBe('The request body is not valid JSON.');

    error(await app.inject({ method: 'POST', url: '/v1/shares' }), 400, 'bad_request');
    error(await post(app, [share]), 400, 'bad_request');

    const form = await app.inject({ method: 'POST', url: '/v1/shares', payload: '<name>Aarav</name>', headers: { 'content-type': 'application/xml' } });
    error(form, 415, 'bad_request');

    error(await post(app, { ...share, name: 'A'.repeat(40_000) }), 413, 'bad_request');
  });

  it('validates share codes and answers not found for unknown or expired ones', async () => {
    const { app, get, clock } = start();
    expect(expectError(await get('/v1/shares/ABC'), 400, 'bad_request')).toBe('The share code must be 6 characters.');
    expectError(await get('/v1/shares/ABCD10'), 400, 'bad_request');
    expectError(await get('/v1/shares/ZZZZZZ'), 404, 'not_found');

    const { code } = (await post(app, share)).json().data;
    clock.set('2026-12-13T00:00:00+05:30');
    expect((await get(`/v1/shares/${code}`)).body.data.trips).toEqual([]);
    clock.set('2027-01-24T00:00:00+05:30');
    expectError(await get(`/v1/shares/${code}`), 404, 'not_found');
  });

  it('deletes idempotently and validates the code', async () => {
    const { app } = start();
    const key = 'a'.repeat(43);
    expect((await remove(app, 'ZZZZZZ', key)).statusCode).toBe(204);
    error(await remove(app, 'nope', key), 400, 'bad_request');
  });
});

describe('errors', () => {
  it('answers unknown addresses and methods with not_found', async () => {
    const { app, get } = start();
    expectError(await get('/v1/nope'), 404, 'not_found');
    expectError(await get('/'), 404, 'not_found');
    const wrongMethod = await app.inject({ method: 'POST', url: '/v1/trains/12951' });
    expectError({ status: wrongMethod.statusCode, body: wrongMethod.json() }, 404, 'not_found');
  });

  it('hides unexpected failures behind a generic internal error', async () => {
    const clock = new TestClock(NOW);
    const lines: string[] = [];
    const rail = {
      getPnr: async () => {
        throw new Error('database password is hunter2, PNR 8524631907');
      },
    } as unknown as RailService;
    const shares = new ShareService({ repository: new MemoryShareRepository(), clock });
    const app = buildApp({
      rail,
      shares,
      accounts: new AccountService({
        repository: new MemoryAccountRepository(),
        verifier: { verify: async () => ({ sub: 'unused', audience: 'unused' }) },
        shares,
        clock,
      }),
      providerName: 'sample',
      budget: () => ({ used: 0, limit: 100 }),
      clock,
      logger: pino({ level: 'info' }, { write: (line: string) => void lines.push(line) }),
    });
    const response = await app.inject({ method: 'GET', url: '/v1/pnr/8524631907' });
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
    // The cause is logged for the operator, with the PNR masked.
    expect(lines.join('')).toContain('hunter2');
    expect(lines.join('')).not.toContain('8524631907');
  });
});
