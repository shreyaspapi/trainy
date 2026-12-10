import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  BadRequestError,
  NotFoundError,
  ProviderBlockedError,
  RateLimitedError,
  UpstreamUnavailableError,
} from '../../../src/domain/errors.js';
import { BLOCKED_RETRY_MS, IrctcDevClient } from '../../../src/providers/irctcdev/client.js';
import { TestClock, fakeFetch, irctcFixture, jsonResponse, sequenceFetch, spyLogger } from '../../helpers.js';

const KEY = 'id_test_key_not_real';
const Anything = z.object({ success: z.boolean() }).loose();

function client(fetchFn: typeof fetch, extra: Partial<ConstructorParameters<typeof IrctcDevClient>[0]> = {}) {
  return new IrctcDevClient({ baseUrl: 'https://api.irctc.dev/', apiKey: KEY, fetch: fetchFn, clock: new TestClock('2026-12-10T12:30:00+05:30'), ...extra });
}

const windowHeaders = (remaining: number, reset = 60) => ({
  'ratelimit-limit': '10',
  'ratelimit-remaining': String(remaining),
  'ratelimit-reset': String(reset),
});

describe('IrctcDevClient', () => {
  it('sends the key as x-api-key with accept: application/json, and nothing else', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse(irctcFixture('stations-search')));
    await client(fetch).get('/api/v1/trains/stations', { q: 'new delhi', skip: undefined }, Anything, 'lookup');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.toString()).toBe('https://api.irctc.dev/api/v1/trains/stations?q=new+delhi');
    expect(calls[0]!.init?.headers).toEqual({ accept: 'application/json', 'x-api-key': KEY });
    expect(calls[0]!.init?.method).toBe('GET');
  });

  it('counts each request against the budget before sending it, and sends none when refused', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse({ success: true }));
    const beforeRequest = vi.fn();
    await client(fetch, { beforeRequest }).get('/health', {}, Anything, 'lookup');
    expect(beforeRequest).toHaveBeenCalledTimes(1);

    const refusing = client(fetch, { beforeRequest: () => { throw new RateLimitedError(); } });
    await expect(refusing.get('/health', {}, Anything, 'lookup')).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toHaveLength(1);
  });

  it.each([401, 402, 403])('treats %i as "blocked": no credits or a bad key', async (status) => {
    const { fetch } = sequenceFetch([jsonResponse(irctcFixture('error-missing-key'), status)]);
    const error = await client(fetch).get('/x', {}, Anything, 'lookup').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderBlockedError);
    expect((error as ProviderBlockedError).retryAfterMs).toBe(BLOCKED_RETRY_MS);
    expect((error as ProviderBlockedError).code).toBe('upstream_unavailable');
  });

  it('takes the blocked time from Retry-After when given', async () => {
    const { fetch } = sequenceFetch([jsonResponse({ success: false, error: 'No credits' }, 402, { 'retry-after': '120' })]);
    const error = await client(fetch).get('/x', {}, Anything, 'lookup').catch((e: unknown) => e);
    expect((error as ProviderBlockedError).retryAfterMs).toBe(120_000);
  });

  it('on a 429 stops asking that endpoint group until the window resets, and only that group', async () => {
    const clock = new TestClock('2026-12-10T12:30:00+05:30');
    const { fetch, calls } = fakeFetch((url) =>
      url.pathname.startsWith('/api/v1/live')
        ? jsonResponse({ success: false, error: 'Too many requests', code: 'RATE_LIMITED' }, 429, windowHeaders(0, 30))
        : jsonResponse({ success: true }),
    );
    const api = client(fetch, { clock });
    await expect(api.get('/api/v1/live/12951', {}, Anything, 'live')).rejects.toBeInstanceOf(RateLimitedError);
    await expect(api.get('/api/v1/live/12952', {}, Anything, 'live')).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toHaveLength(1);
    await api.get('/api/v1/trains/stations', {}, Anything, 'lookup');
    expect(calls).toHaveLength(2);
    clock.advance(31_000);
    await expect(api.get('/api/v1/live/12951', {}, Anything, 'live')).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toHaveLength(3);
  });

  it('treats a 429 that says the credits are gone as blocked', async () => {
    const { fetch } = sequenceFetch([jsonResponse({ success: false, error: 'Monthly quota exhausted', code: 'QUOTA_EXCEEDED' }, 429)]);
    await expect(client(fetch).get('/x', {}, Anything, 'lookup')).rejects.toBeInstanceOf(ProviderBlockedError);
  });

  it('stops asking a group whose window the success headers report as used up', async () => {
    const clock = new TestClock('2026-12-10T12:30:00+05:30');
    const { fetch, calls } = fakeFetch(() => jsonResponse({ success: true }, 200, windowHeaders(0, 45)));
    const api = client(fetch, { clock });
    await api.get('/api/v1/live/12951', {}, Anything, 'live');
    await expect(api.get('/api/v1/live/12951', {}, Anything, 'live')).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toHaveLength(1);
    clock.advance(45 * 1000);
    await api.get('/api/v1/live/12951', {}, Anything, 'live');
    expect(calls).toHaveLength(2);
  });

  it.each([
    [404, NotFoundError],
    [400, BadRequestError],
    [500, UpstreamUnavailableError],
    [503, UpstreamUnavailableError],
  ])('maps %i to %o, without retrying', async (status, type) => {
    const { fetch, calls } = fakeFetch(() => jsonResponse({ success: false, error: 'x' }, status));
    await expect(client(fetch).get('/x', {}, Anything, 'lookup')).rejects.toBeInstanceOf(type);
    expect(calls).toHaveLength(1);
  });

  it('reads success: false with a 200 status', async () => {
    const notFound = sequenceFetch([jsonResponse({ success: false, error: 'Train not found', code: 'TRAIN_NOT_FOUND' })]);
    await expect(client(notFound.fetch).get('/x', {}, Anything, 'lookup')).rejects.toBeInstanceOf(NotFoundError);
    const other = sequenceFetch([jsonResponse({ success: false, error: 'Upstream down' })]);
    await expect(client(other.fetch).get('/x', {}, Anything, 'lookup')).rejects.toBeInstanceOf(UpstreamUnavailableError);
  });

  it('turns a timeout or network failure into upstream_unavailable', async () => {
    const timeout = sequenceFetch([() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }]);
    await expect(client(timeout.fetch).get('/x', {}, Anything, 'lookup')).rejects.toThrow('took too long');
    const network = sequenceFetch([() => { throw new TypeError('fetch failed'); }]);
    await expect(client(network.fetch).get('/x', {}, Anything, 'lookup')).rejects.toThrow('could not be reached');
  });

  it('rejects an unexpected shape, logging where it differs but not the payload', async () => {
    const logger = spyLogger();
    const { fetch } = sequenceFetch([jsonResponse({ success: true, data: { secret: 'passenger' } })]);
    const schema = z.object({ data: z.object({ trainNo: z.string() }) });
    await expect(client(fetch, { logger }).get('/x', {}, schema, 'schedule')).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(logger.lines()).toContain('data.trainNo');
    expect(logger.lines()).not.toContain('passenger');
  });

  it('never logs the key or a full PNR', async () => {
    const logger = spyLogger();
    const { fetch } = sequenceFetch([jsonResponse({ success: false, error: 'x' }, 500)]);
    await client(fetch, { logger }).get('/api/v1/pnr/8524631907', {}, Anything, 'pnr').catch(() => {});
    expect(logger.lines()).toContain('*******907');
    expect(logger.lines()).not.toContain('8524631907');
    expect(logger.lines()).not.toContain(KEY);
  });
});
