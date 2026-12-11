/**
 * The whole stack on the RailRadar provider: real composition root, real
 * routes, services, cache, budget, client and mappers. Only `fetch` is fake,
 * and it answers with the example responses from the RailRadar documentation.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  PnrStatusSchema,
  PunctualitySchema,
  StationBoardSchema,
  StationSearchSchema,
  TrainSchema,
  TrainSearchSchema,
  TrainsBetweenSchema,
  envelopeOf,
} from '../../src/domain/contract.js';
import { MINUTE, errorEnvelope, fakeFetch, jsonResponse, loadFixture, railRadarFixtureFetch } from '../helpers.js';
import { createTestApp, type TestApp } from './testApp.js';

/** A few minutes after the documented live example was taken. */
const NOW = '2026-11-02T14:05:00+05:30';

let current: TestApp | undefined;

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

function start(env: Record<string, string>, fetchFn: typeof fetch): TestApp {
  current = createTestApp({ RAILRADAR_API_KEY: 'rg_test_key', ...env }, { fetch: fetchFn }, NOW);
  return current;
}

describe('RailRadar provider end to end', () => {
  it('is selected when an API key is configured', async () => {
    const { fetch, calls } = railRadarFixtureFetch();
    const { get } = start({}, fetch);
    expect((await get('/health')).body).toEqual({
      status: 'ok',
      provider: 'railradar',
      budget: { used: 0, limit: 100_000 },
      providers: [{ name: 'railradar', budget: { used: 0, limit: 100_000 }, circuit: 'closed' }],
    });
    expect(calls).toHaveLength(0);
  });

  it('builds a train from schedule, route and live status in three upstream requests', async () => {
    const { fetch, calls } = railRadarFixtureFetch();
    const { get } = start({}, fetch);
    const response = await get('/v1/trains/12919?date=2026-11-02');

    expect(response.status).toBe(200);
    expect(envelopeOf(TrainSchema).parse(response.body)).toEqual(response.body);
    // The reading is the provider's own timestamp, a few minutes before it was fetched.
    expect(response.body.meta).toEqual({ source: 'railradar', fetchedAt: NOW, readingAt: '2026-11-02T14:01:51+05:30', cached: false, stale: false });

    const train = response.body.data;
    expect(train).toMatchObject({
      number: '12919',
      name: 'Malwa SF Express',
      date: '2026-11-02',
      from: { code: 'DADN', name: 'Dr. Ambedkar Nagar' },
      to: { code: 'SVDK', name: 'Shri Mata Vaishno Devi Katra' },
      distanceKm: 1639.3,
      durationMinutes: 1720,
      route: [
        [75.77085, 22.55516],
        [75.7709, 22.56017],
        [75.77082, 22.56096],
      ],
    });
    expect(train.formation).toHaveLength(23);
    expect(train.stops).toEqual([
      {
        code: 'DADN',
        name: 'Dr. Ambedkar Nagar',
        lat: 22.55514,
        lon: 75.77084,
        distanceKm: 0,
        day: 1,
        scheduledArrival: null,
        scheduledDeparture: '2026-11-02T11:50:00+05:30',
        expectedArrival: null,
        // Observed departure and platform come from the live feed.
        expectedDeparture: '2026-11-02T11:57:54+05:30',
        delayMinutes: 8,
        platform: '1',
        status: 'departed',
        // Stations without a stop, timed by distance between the two stops, plus the 4-minute
        // delay at Indore. Indore was due
        // at 12:09, so by 14:01 the train is taken to be past both.
        passing: [
          {
            code: 'RAU',
            name: 'Rau',
            lat: 22.63562,
            lon: 75.81325,
            distanceKm: 9.6,
            scheduledPass: '2026-11-02T11:57:00+05:30',
            expectedPass: '2026-11-02T12:01:00+05:30',
            status: 'passed',
          },
          {
            code: 'RJNR',
            name: 'Rajendra Nagar',
            lat: 22.68436,
            lon: 75.83621,
            distanceKm: 14.8,
            scheduledPass: '2026-11-02T12:01:00+05:30',
            expectedPass: '2026-11-02T12:05:00+05:30',
            status: 'passed',
          },
        ],
      },
      {
        code: 'INDB',
        name: 'Indore Jn',
        lat: 22.717285,
        lon: 75.867913,
        distanceKm: 21.1,
        day: 1,
        scheduledArrival: '2026-11-02T12:05:00+05:30',
        scheduledDeparture: null,
        // No live data for this stop: it inherits the train's current 4-minute delay.
        expectedArrival: '2026-11-02T12:09:00+05:30',
        expectedDeparture: null,
        delayMinutes: 4,
        platform: '4',
        status: 'next',
        passing: [],
      },
    ]);
    expect(train.live).toEqual({
      status: 'running',
      // The documented example has no coordinates, and Indore was due at 12:09 but not reached
      // by 14:01: the train is held at the track point nearest Indore, estimated.
      lat: 22.56096,
      lon: 75.77082,
      speedKmh: null,
      delayMinutes: 4,
      lastStationCode: 'DADN',
      nextStationCode: 'INDB',
      description: 'At Ujjain Jn',
      updatedAt: '2026-11-02T14:01:51+05:30',
      estimated: true,
    });

    expect(calls.map((call) => `${call.url.pathname}${call.url.search}`).sort()).toEqual([
      '/v1/trains/12919',
      '/v1/trains/12919/live?date=2026-11-02&haltsOnly=true&includeCoordinates=true',
      '/v1/trains/12919/route?format=geojson',
    ]);
    expect((await get('/health')).body.budget).toEqual({ used: 3, limit: 100_000 });
  });

  it('maps every other endpoint into the contract', async () => {
    const { fetch } = railRadarFixtureFetch();
    const { get } = start({}, fetch);
    const cases = [
      ['/v1/trains/search?q=rajdhani', TrainSearchSchema],
      ['/v1/stations/search?q=delhi', StationSearchSchema],
      ['/v1/pnr/1234567890', PnrStatusSchema],
      ['/v1/stations/INDB/board', StationBoardSchema],
      ['/v1/stations/INDB/board?type=arrivals&hours=8', StationBoardSchema],
      ['/v1/trains/between?from=UJN&to=INDB&date=2026-11-03', TrainsBetweenSchema],
      ['/v1/trains/12002/punctuality', PunctualitySchema],
      ['/v1/trains/12919', TrainSchema],
    ] as const;
    for (const [path, schema] of cases) {
      const response = await get(path);
      expect(response.status, path).toBe(200);
      expect(envelopeOf(schema).parse(response.body), path).toEqual(response.body);
      expect(response.body.meta.source).toBe('railradar');
    }
  });

  it('does not ask for a prediction when the PNR is confirmed, and does when it is not', async () => {
    const waitlisted = loadFixture('pnr');
    waitlisted.data.pnrNumber = '2457719036';
    waitlisted.data.passengers[0] = { ...waitlisted.data.passengers[0], currentStatus: 'WL/12', isConfirmed: false, isWaitlisted: true };
    const fixtures = railRadarFixtureFetch();
    const { fetch, calls } = fakeFetch((url, init) =>
      url.pathname === '/v1/pnr/2457719036' ? jsonResponse(waitlisted) : fixtures.fetch(url, init),
    );
    const { get } = start({ PNR_PREDICTION: 'on' }, fetch);

    expect((await get('/v1/pnr/1234567890')).body.data.confirmationChance).toBeNull();
    expect(calls.map((call) => call.url.pathname)).toEqual(['/v1/pnr/1234567890']);

    const pending = await get('/v1/pnr/2457719036');
    expect(pending.body.data).toMatchObject({ confirmationChance: 0.85, passengers: [{ currentStatus: 'WL 12', confirmed: false }] });
    expect(calls.map((call) => call.url.pathname).slice(1)).toEqual(['/v1/pnr/2457719036', '/v1/pnr/2457719036/prediction']);
  });

  it('serves repeats from cache without touching the upstream or the budget', async () => {
    const { fetch, calls } = railRadarFixtureFetch();
    const { get, clock } = start({}, fetch);
    await get('/v1/trains/12919?date=2026-11-02');
    clock.advance(MINUTE / 2);
    const repeat = await get('/v1/trains/12919?date=2026-11-02');
    expect(repeat.body.meta).toEqual({ source: 'railradar', fetchedAt: NOW, readingAt: '2026-11-02T14:01:51+05:30', cached: true, stale: false });
    expect(calls).toHaveLength(3);
    // Departures and arrivals of one station share a single upstream call.
    await get('/v1/stations/INDB/board');
    await get('/v1/stations/INDB/board?type=arrivals');
    expect(calls).toHaveLength(4);
  });

  describe('budget', () => {
    it('stops calling the upstream at the cap: stale data where there is some, rate_limited where there is none', async () => {
      const { fetch, calls } = railRadarFixtureFetch();
      const { get, clock } = start({ RAILRADAR_MONTHLY_BUDGET: '3' }, fetch);

      expect((await get('/v1/trains/12919?date=2026-11-02')).status).toBe(200);
      expect((await get('/health')).body.budget).toEqual({ used: 3, limit: 3 });

      // Nothing cached for this one: a typed error, and no request leaves the building.
      const refused = await get('/v1/stations/INDB/board');
      expect(refused.status).toBe(429);
      expect(refused.body.error.code).toBe('rate_limited');
      expect(refused.body.error.message).toMatch(/quota/);

      // The live reading is past its 5 min and cannot be refreshed: it is served stale, projected to now.
      clock.advance(5 * MINUTE);
      const stale = await get('/v1/trains/12919?date=2026-11-02');
      expect(stale.status).toBe(200);
      expect(stale.body.meta).toEqual({ source: 'railradar', fetchedAt: NOW, readingAt: '2026-11-02T14:01:51+05:30', cached: true, stale: true });
      expect(stale.body.data.live).toMatchObject({ status: 'running', estimated: true });

      expect(calls).toHaveLength(3);
      expect((await get('/health')).body.budget).toEqual({ used: 3, limit: 3 });
    });

    it('starts again when the month changes', async () => {
      const { fetch } = railRadarFixtureFetch();
      const { get, clock } = start({ RAILRADAR_MONTHLY_BUDGET: '1' }, fetch);
      expect((await get('/v1/trains/search?q=raj')).status).toBe(200);
      expect((await get('/v1/trains/search?q=shatabdi')).status).toBe(429);

      clock.set('2026-12-01T00:00:00+05:30');
      expect((await get('/health')).body.budget).toEqual({ used: 0, limit: 1 });
      expect((await get('/v1/trains/search?q=duronto')).status).toBe(200);
    });

    it("follows the upstream's own count when it reports less remaining", async () => {
      const { fetch } = fakeFetch(() => jsonResponse(loadFixture('search-trains'), 200, { 'X-RateLimit-Remaining-Month': '1' }));
      const { get } = start({}, fetch);
      await get('/v1/trains/search?q=raj');
      expect((await get('/health')).body.budget).toEqual({ used: 99_999, limit: 100_000 });
    });
  });

  describe('upstream failures', () => {
    it('answers upstream_unavailable after one retry, counting both attempts', async () => {
      const { fetch, calls } = fakeFetch(() => jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), 503));
      const { get } = start({}, fetch);
      const response = await get('/v1/stations/NDLS/board');
      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: { code: 'upstream_unavailable', message: 'The rail data provider is not responding right now.' },
      });
      expect(calls).toHaveLength(2);
      expect((await get('/health')).body.budget.used).toBe(2);

      // Asked again straight away, the upstream is left alone.
      expect((await get('/v1/stations/NDLS/board')).status).toBe(503);
      expect(calls).toHaveLength(2);
    });

    it('answers not_found for an unknown train and remembers it', async () => {
      const { fetch, calls } = fakeFetch(() => jsonResponse(errorEnvelope('TRAIN_NOT_FOUND'), 404));
      const { get } = start({}, fetch);
      for (let i = 0; i < 3; i += 1) {
        const response = await get('/v1/trains/99999');
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('not_found');
      }
      expect(calls).toHaveLength(1);
    });

    it('answers not_found when the upstream has no punctuality history', async () => {
      const { fetch } = fakeFetch((url) =>
        url.pathname.endsWith('/delay')
          ? jsonResponse({ success: true, data: { trainNumber: '12951', trainName: 'X', route: [], message: 'Insufficient historical delay data available for this train.' }, meta: {} })
          : jsonResponse(loadFixture('exceptions')),
      );
      const { get } = start({}, fetch);
      const response = await get('/v1/trains/12951/punctuality');
      expect(response.status).toBe(404);
      expect(response.body.error.message).toBe('There is no punctuality history for that train yet.');
    });

    it('answers upstream_unavailable when the payload is not what the docs describe', async () => {
      const { fetch } = fakeFetch(() => jsonResponse({ success: true, data: { unexpected: true }, meta: {} }));
      const { get } = start({}, fetch);
      const response = await get('/v1/pnr/1234567890');
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('upstream_unavailable');
    });

    it('degrades gracefully: schedule only when route and live status fail', async () => {
      const { fetch } = fakeFetch((url) =>
        /^\/v1\/trains\/\d+$/.test(url.pathname) ? jsonResponse(loadFixture('schedule')) : jsonResponse(errorEnvelope('INTERNAL_ERROR'), 500),
      );
      const { get } = start({}, fetch);
      const response = await get('/v1/trains/12919?date=2026-11-02');
      expect(response.status).toBe(200);
      expect(envelopeOf(TrainSchema).parse(response.body)).toEqual(response.body);
      expect(response.body.data.live).toBeNull();
      // Stop coordinates stand in for the missing geometry.
      expect(response.body.data.route).toEqual([
        [75.77084, 22.55514],
        [75.867913, 22.717285],
      ]);
      expect(response.body.data.stops.map((stop: any) => stop.status)).toEqual(['departed', 'departed']);
    });
  });

  it('sends the upstream nothing but the lookup itself and the API key', async () => {
    const { fetch, calls } = railRadarFixtureFetch();
    const { app, get } = start({}, fetch);
    await app.inject({
      method: 'POST',
      url: '/v1/shares',
      payload: { name: 'Aarav', trainNumber: '12952', date: '2026-11-02', fromCode: 'NDLS', toCode: 'MMCT' },
    });
    await app.inject({ method: 'GET', url: '/v1/trains/12919', headers: { 'user-agent': 'Trainy/1.0 (iPhone; Aarav)', 'x-device-id': 'ABC-123' } });
    await get('/v1/pnr/1234567890');

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.url.origin).toBe('https://api.railradar.in');
      expect(call.init?.method).toBe('GET');
      expect(call.init?.body).toBeUndefined();
      expect([...new Headers(call.init?.headers).keys()].sort()).toEqual(['accept', 'authorization']);
      expect(call.url.toString()).not.toMatch(/Aarav|ABC-123|iPhone/);
    }
    // Creating a share makes no upstream request at all.
    expect(calls.some((call) => call.url.pathname.includes('shares'))).toBe(false);
  });
});
