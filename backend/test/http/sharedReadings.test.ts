/**
 * One upstream reading serves everyone: cache keys name the resource only
 * (train and run, PNR, station), never the caller, and concurrent requests
 * for the same thing share one upstream call. Run through the whole stack
 * with irctc.dev answering from saved responses.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MINUTE, irctcFixtureFetch } from '../helpers.js';
import { createTestApp, type TestApp } from './testApp.js';

const USERS = 1000;
/** 16:45: 12951 leaves at 17:00, so its live status is due. */
const NOW = '2026-12-10T16:45:00+05:30';

let current: TestApp | undefined;

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

function start() {
  const { fetch, calls } = irctcFixtureFetch();
  // No per-IP limit, so nothing but the cache stands between the users and the upstream.
  current = createTestApp({ IRCTCDEV_API_KEY: 'id_test_key', RATE_LIMIT_PER_MINUTE: '0', IRCTCDEV_PER_MINUTE: '0' }, { fetch }, NOW);
  const { app } = current;
  /** `USERS` concurrent requests, each from its own address. */
  const crowd = async (pathFor: (user: number) => string) => {
    const responses = await Promise.all(
      Array.from({ length: USERS }, (_, user) =>
        app.inject({ method: 'GET', url: pathFor(user), remoteAddress: `10.0.${user >> 8}.${user & 255}` }),
      ),
    );
    for (const response of responses) expect(response.statusCode).toBe(200);
    return responses.map((response) => response.json());
  };
  const upstream = (path: string) => calls.filter((call) => call.url.pathname === path).length;
  return { crowd, calls, upstream, clock: current.clock };
}

describe(`${USERS} users at once`, () => {
  it('make one schedule and one live call for the same train, dated or not, and none within the refresh interval', async () => {
    const { crowd, calls, upstream, clock } = start();
    const bodies = await crowd((user) => (user % 2 === 0 ? '/v1/trains/12951' : '/v1/trains/12951?date=2026-12-10'));
    expect(upstream('/api/v1/trains/12951')).toBe(1);
    expect(upstream('/api/v1/live/12951')).toBe(1);
    expect(calls).toHaveLength(2);
    // Everyone sees the same reading.
    expect(new Set(bodies.map((body) => body.meta.readingAt)).size).toBe(1);
    expect(new Set(bodies.map((body) => body.data.date))).toEqual(new Set(['2026-12-10']));

    clock.advance(4 * MINUTE);
    await crowd(() => '/v1/trains/12951');
    expect(calls).toHaveLength(2);
  });

  it('make one call for the same PNR, and none within its lifetime', async () => {
    const { crowd, calls, clock } = start();
    await crowd(() => '/v1/pnr/2265248473');
    expect(calls.map((call) => call.url.pathname)).toEqual(['/api/v1/pnr/2265248473']);

    clock.advance(29 * MINUTE);
    await crowd(() => '/v1/pnr/2265248473');
    expect(calls).toHaveLength(1);
  });

  it('make one call for the same station board, whatever the view or window, and none within 5 min', async () => {
    const { crowd, calls, clock } = start();
    const views = ['type=departures&hours=2', 'type=arrivals&hours=4', 'type=departures&hours=8', 'type=arrivals&hours=2'];
    await crowd((user) => `/v1/stations/NDLS/board?${views[user % views.length]}`);
    expect(calls.map((call) => call.url.pathname)).toEqual(['/api/v1/live/station/NDLS']);

    clock.advance(5 * MINUTE - 1000);
    await crowd((user) => `/v1/stations/NDLS/board?${views[user % views.length]}`);
    expect(calls).toHaveLength(1);
  });
});
