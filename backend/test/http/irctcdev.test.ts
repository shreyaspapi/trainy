/**
 * The whole stack with irctc.dev, alone and ahead of RailRadar: real
 * composition root, routes, services, cache, router, budgets, clients and
 * mappers. Only `fetch` is fake: irctc.dev answers with the saved real
 * responses, RailRadar with its documented examples.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { createContainer, resolveProviderOrder } from '../../src/container.js';
import {
  HealthSchema,
  PnrStatusSchema,
  StationBoardSchema,
  StationSearchSchema,
  TrainSchema,
  TrainSearchSchema,
  TrainsBetweenSchema,
  envelopeOf,
} from '../../src/domain/contract.js';
import { fakeFetch, irctcFixture, irctcFixtureFetch, jsonResponse, railRadarFixtureFetch } from '../helpers.js';
import { createTestApp, type TestApp } from './testApp.js';

/** Shortly after the real responses were captured. */
const NOW = '2026-12-10T12:30:00+05:30';
const IRCTC = { IRCTCDEV_API_KEY: 'id_test_key' };
const BOTH = { IRCTCDEV_API_KEY: 'id_test_key', RAILRADAR_API_KEY: 'rg_test_key' };

let current: TestApp | undefined;

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

function start(env: Record<string, string>, fetchFn: typeof fetch, now = NOW): TestApp {
  current = createTestApp(env, { fetch: fetchFn }, now);
  return current;
}

/** irctc.dev and RailRadar behind one fake `fetch`, told apart by host. */
function bothFetch(irctc = irctcFixtureFetch().fetch) {
  const railradar = railRadarFixtureFetch();
  const calls: string[] = [];
  const { fetch } = fakeFetch((url, init) => {
    const host = url.hostname === 'api.irctc.dev' ? 'irctcdev' : 'railradar';
    calls.push(`${host} ${url.pathname}`);
    return (host === 'irctcdev' ? irctc : railradar.fetch)(url, init);
  });
  return { fetch, calls };
}

describe('irctc.dev alone', () => {
  it('is selected when only its key is set, and reported by /health', async () => {
    const { fetch, calls } = irctcFixtureFetch();
    const { get } = start(IRCTC, fetch);
    const health = (await get('/health')).body;
    expect(HealthSchema.parse(health)).toEqual(health);
    expect(health).toEqual({
      status: 'ok',
      provider: 'irctcdev',
      budget: { used: 0, limit: 10_000 },
      providers: [{ name: 'irctcdev', budget: { used: 0, limit: 10_000 }, circuit: 'closed' }],
    });
    expect(calls).toHaveLength(0);
  });

  it('builds a train from the real schedule, and reads live status only from 30 min before departure', async () => {
    const { fetch, calls } = irctcFixtureFetch();
    const { get, clock } = start(IRCTC, fetch);
    // 12:30, departure at 17:00: the schedule alone.
    const early = await get('/v1/trains/12951?date=2026-12-10');
    expect(early.body.data.live).toBeNull();
    expect(calls.map((call) => call.url.pathname)).toEqual(['/api/v1/trains/12951']);

    clock.set('2026-12-10T16:30:00+05:30');
    const response = await get('/v1/trains/12951?date=2026-12-10');
    expect(response.status).toBe(200);
    expect(envelopeOf(TrainSchema).parse(response.body)).toEqual(response.body);
    expect(response.body.meta).toMatchObject({ source: 'irctcdev', cached: false, stale: false });
    expect(response.body.data).toMatchObject({
      number: '12951',
      date: '2026-12-10',
      from: { code: 'MMCT' },
      to: { code: 'NDLS' },
      distanceKm: 1380,
      durationMinutes: 932,
      formation: [],
      live: { status: 'not_started', lastStationCode: 'MMCT', nextStationCode: 'MMCT', estimated: false },
    });
    // No track geometry from irctc.dev: the route is drawn through the stops.
    expect(response.body.data.route).toHaveLength(8);
    expect(calls.map((call) => call.url.pathname)).toEqual(['/api/v1/trains/12951', '/api/v1/live/12951']);
    expect((await get('/health')).body.budget.used).toBe(2);
  });

  it('places a running train by stop names, including a report from between two stops', async () => {
    // The real "not started" answer, turned into a run under way the way the real 12627 answer looks.
    const body = irctcFixture('live-12951-not-started');
    body.data.locationStatus = 'departed from';
    body.data.currentLocation = 'Bharuch Jn';
    body.data.currentDelayMin = 12;
    body.data.lastUpdated = '10 Dec 2026 20:31';
    body.data.stops.forEach((stop: any, index: number) => {
      stop.status = index < 3 ? 'passed' : 'upcoming';
      stop.delayMin = 12;
    });
    body.data.stops.splice(3, 0, { ...body.data.stops[2], stationName: 'Bharuch Jn', status: 'current', distanceKm: null, arrives: '20:31', departs: '20:31' });
    const { fetch } = irctcFixtureFetch({ '^/api/v1/live/12951$': () => jsonResponse(body) });
    const { get } = start(IRCTC, fetch, '2026-12-10T20:35:00+05:30');

    const response = await get('/v1/trains/12951?date=2026-12-10');
    expect(envelopeOf(TrainSchema).parse(response.body)).toEqual(response.body);
    const train = response.body.data;
    expect(train.stops.map((stop: any) => stop.status)).toEqual(['departed', 'departed', 'departed', 'next', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(train.live).toMatchObject({
      status: 'running',
      lastStationCode: 'ST',
      nextStationCode: 'BRC',
      delayMinutes: 12,
      description: 'Departed from Bharuch Jn',
      updatedAt: '2026-12-10T20:31:00+05:30',
      // A 4 min old reading: carried on from the reported spot towards Vadodara.
      estimated: true,
    });
    expect(response.body.meta.readingAt).toBe('2026-12-10T20:31:00+05:30');
    const brc = train.stops[3];
    expect(train.live.lat).toBeGreaterThan(21.2038763);
    expect(train.live.lat).toBeLessThan(brc.lat);
    expect(train.stops[3]).toMatchObject({ code: 'BRC', delayMinutes: 12, expectedArrival: '2026-12-10T21:06:00+05:30' });
  });

  it('serves searches, the board, trains between and PNR, each valid against the contract', async () => {
    const { fetch } = irctcFixtureFetch();
    const { get } = start(IRCTC, fetch);
    const cases: Array<[string, Parameters<typeof envelopeOf>[0]]> = [
      ['/v1/trains/search?q=duronto', TrainSearchSchema],
      ['/v1/stations/search?q=new%20delhi', StationSearchSchema],
      ['/v1/stations/NDLS/board?type=departures&hours=2', StationBoardSchema],
      ['/v1/stations/NDLS/board?type=arrivals&hours=2', StationBoardSchema],
      ['/v1/trains/between?from=MMCT&to=NDLS&date=2026-12-11', TrainsBetweenSchema],
      ['/v1/pnr/2265248473', PnrStatusSchema],
    ];
    for (const [path, schema] of cases) {
      const response = await get(path);
      expect(response.status, path).toBe(200);
      expect(envelopeOf(schema).parse(response.body)).toEqual(response.body);
      expect(response.body.meta.source).toBe('irctcdev');
    }
  });

  it('answers 503 for what it cannot serve, and never with sample data', async () => {
    const { fetch } = irctcFixtureFetch();
    const { get } = start(IRCTC, fetch);
    const response = await get('/v1/trains/12951/punctuality');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('upstream_unavailable');
  });

  it('answers 503 rather than sample data when irctc.dev fails', async () => {
    const { fetch } = fakeFetch(() => jsonResponse({ success: false, error: 'down' }, 500));
    const { get } = start(IRCTC, fetch);
    const response = await get('/v1/trains/12951');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('Rajdhani');
  });

  it('answers rate_limited when its budget is spent and nothing is cached', async () => {
    const { fetch, calls } = irctcFixtureFetch();
    const { get } = start({ ...IRCTC, IRCTCDEV_MONTHLY_BUDGET: '1' }, fetch);
    expect((await get('/v1/stations/search?q=new%20delhi')).status).toBe(200);
    expect((await get('/v1/stations/search?q=delhi')).status).toBe(429);
    expect(calls).toHaveLength(1);
  });
});

describe('irctc.dev ahead of RailRadar', () => {
  it('lists both providers in /health, irctc.dev first', async () => {
    const { fetch } = bothFetch();
    const { get } = start(BOTH, fetch);
    expect((await get('/health')).body).toEqual({
      status: 'ok',
      provider: 'irctcdev',
      budget: { used: 0, limit: 10_000 },
      providers: [
        { name: 'irctcdev', budget: { used: 0, limit: 10_000 }, circuit: 'closed' },
        { name: 'railradar', budget: { used: 0, limit: 100_000 }, circuit: 'closed' },
      ],
    });
  });

  it('takes what irctc.dev lacks from RailRadar: geometry and coach order', async () => {
    const { fetch, calls } = bothFetch();
    const { get } = start(BOTH, fetch);
    const response = await get('/v1/trains/12951?date=2026-12-10');
    expect(response.status).toBe(200);
    expect(envelopeOf(TrainSchema).parse(response.body)).toEqual(response.body);
    expect(response.body.meta.source).toBe('irctcdev');
    // RailRadar's documented geometry (3 points), not the 8 stop coordinates.
    expect(response.body.data.route).toHaveLength(3);
    expect(response.body.data.formation.length).toBeGreaterThan(0);
    expect(calls).toEqual(
      expect.arrayContaining([
        'irctcdev /api/v1/trains/12951',
        'railradar /v1/trains/12951/route',
        'railradar /v1/trains/12951/coaches',
      ]),
    );
    expect(calls.filter((call) => call.startsWith('irctcdev /api/v1/trains/12951/'))).toEqual([]);
  });

  it('serves punctuality from RailRadar', async () => {
    const { fetch } = bothFetch();
    const { get } = start(BOTH, fetch, '2026-11-02T14:05:00+05:30');
    const response = await get('/v1/trains/12919/punctuality');
    expect(response.status).toBe(200);
    expect(response.body.meta.source).toBe('railradar');
  });

  it('falls through to RailRadar when irctc.dev is out of credits (402), and opens its circuit', async () => {
    const blocked = fakeFetch(() => jsonResponse({ success: false, error: 'Insufficient credits', code: 'PAYMENT_REQUIRED' }, 402));
    const { fetch, calls } = bothFetch(blocked.fetch);
    const { get } = start(BOTH, fetch, '2026-11-02T14:05:00+05:30');
    const response = await get('/v1/trains/12919?date=2026-11-02');
    expect(response.status).toBe(200);
    expect(response.body.meta.source).toBe('railradar');
    expect(response.body.data.name).toBe('Malwa SF Express');
    const health = (await get('/health')).body;
    expect(health.providers[0]).toMatchObject({ name: 'irctcdev', circuit: 'open' });
    // Once blocked, irctc.dev is not asked again for the other parts.
    expect(calls.filter((call) => call.startsWith('irctcdev'))).toHaveLength(1);
  });

  it('falls through to RailRadar when irctc.dev rate-limits (429)', async () => {
    const limited = fakeFetch(() => jsonResponse({ success: false, error: 'Too many requests' }, 429, { 'ratelimit-remaining': '0', 'ratelimit-reset': '60' }));
    const { fetch } = bothFetch(limited.fetch);
    const { get } = start(BOTH, fetch, '2026-11-02T14:05:00+05:30');
    const response = await get('/v1/stations/search?q=new%20delhi');
    expect(response.status).toBe(200);
    expect(response.body.meta.source).toBe('railradar');
  });

  it('follows a per-capability order', async () => {
    const { fetch, calls } = bothFetch();
    const { get } = start({ ...BOTH, PROVIDER_ORDER_SEARCH: 'railradar,irctcdev' }, fetch);
    expect((await get('/v1/stations/search?q=new%20delhi')).body.meta.source).toBe('railradar');
    expect(calls).toEqual(['railradar /v1/lookup/search/stations']);
  });

  it('follows PROVIDER_ORDER', async () => {
    const { fetch } = bothFetch();
    const { get } = start({ ...BOTH, PROVIDER_ORDER: 'railradar,irctcdev' }, fetch);
    expect((await get('/health')).body.provider).toBe('railradar');
    expect((await get('/v1/stations/search?q=new%20delhi')).body.meta.source).toBe('railradar');
  });
});

describe('provider selection', () => {
  const config = (env: Record<string, string>) => loadConfig({ DATA_DIR: './unused-in-tests', ...env });

  it('keeps only providers whose key is set, in PROVIDER_ORDER', () => {
    expect(resolveProviderOrder(config(BOTH))).toEqual(['irctcdev', 'railradar']);
    expect(resolveProviderOrder(config({ RAILRADAR_API_KEY: 'k' }))).toEqual(['railradar']);
    expect(resolveProviderOrder(config({ ...BOTH, PROVIDER_ORDER: 'railradar' }))).toEqual(['railradar']);
  });

  it('never mixes the sample provider with real ones', () => {
    expect(resolveProviderOrder(config({ ...IRCTC, PROVIDER_ORDER: 'sample,irctcdev' }))).toEqual(['irctcdev']);
  });

  it('uses the sample provider only when no key is set, and never in production', () => {
    expect(resolveProviderOrder(config({}))).toEqual(['sample']);
    expect(() => resolveProviderOrder(config({ NODE_ENV: 'production' }))).toThrow(/refusing to serve sample data in production/);
    expect(resolveProviderOrder(config({ ...IRCTC, NODE_ENV: 'production' }))).toEqual(['irctcdev']);
  });

  it('refuses an order that names no provider with a key', () => {
    expect(() => resolveProviderOrder(config({ ...IRCTC, PROVIDER_ORDER: 'railradar' }))).toThrow(/PROVIDER_ORDER/);
    expect(() => createContainer(config({ ...IRCTC, PROVIDER_ORDER: 'railradar' }))).toThrow(/PROVIDER_ORDER/);
  });
});

describe('a train asked for by boarding date', () => {
  it('finds the run from the station and the day the traveller boards there', async () => {
    const { fetch } = irctcFixtureFetch();
    const { get } = start(IRCTC, fetch);
    // Kota is reached at 03:15 on the second day: boarding there on 11 Dec is the run that started on 10 Dec.
    const response = await get('/v1/trains/12951?date=2026-12-11&from=kota');
    expect(response.status).toBe(200);
    expect(response.body.data.date).toBe('2026-12-10');
    expect((await get('/v1/trains/12951?date=2026-12-10&from=MMCT')).body.data.date).toBe('2026-12-10');
    // Without a date, `from` changes nothing.
    expect((await get('/v1/trains/12951?from=KOTA')).status).toBe(200);
  });

  it('refuses a station that is not on the route', async () => {
    const { fetch } = irctcFixtureFetch();
    const { get } = start(IRCTC, fetch);
    expect(await get('/v1/trains/12951?date=2026-12-11&from=HWH')).toEqual({
      status: 400,
      body: { error: { code: 'bad_request', message: 'That station is not on the route of this train.' } },
    });
  });
});
