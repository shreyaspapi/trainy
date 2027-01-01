import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  BadRequestError,
  NotFoundError,
  RateLimitedError,
  UpstreamUnavailableError,
} from '../../../src/domain/errors.js';
import { RailRadarClient, segment, type RailRadarClientOptions } from '../../../src/providers/railradar/client.js';
import { errorEnvelope, fakeFetch, jsonResponse, okEnvelope, sequenceFetch, spyLogger } from '../../helpers.js';

const API_KEY = 'rg_test_key_do_not_log';
const Thing = z.object({ value: z.number() });

const clientWith = (fetchFn: typeof fetch, extra: Partial<RailRadarClientOptions> = {}) =>
  new RailRadarClient({
    baseUrl: 'https://api.railradar.in/v1/',
    apiKey: API_KEY,
    fetch: fetchFn,
    timeoutMs: 1000,
    retryDelayMs: 0,
    ...extra,
  });

const networkFailure = (): Response => {
  throw new TypeError('fetch failed');
};

describe('RailRadarClient', () => {
  it('sends a GET with the bearer key and returns the validated data', async () => {
    const { fetch, calls } = fakeFetch(() => jsonResponse(okEnvelope({ value: 7, extra: 'ignored' })));
    const data = await clientWith(fetch).get('/trains/12951/live', { date: '2026-12-09', haltsOnly: true, skip: undefined }, Thing);

    expect(data).toEqual({ value: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.toString()).toBe('https://api.railradar.in/v1/trains/12951/live?date=2026-12-09&haltsOnly=true');
    expect(calls[0]!.init?.method).toBe('GET');
    const headers = new Headers(calls[0]!.init?.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(headers.get('accept')).toBe('application/json');
    // The key travels in the header only, never in the URL.
    expect(calls[0]!.url.toString()).not.toContain(API_KEY);
    expect(calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('encodes path segments', () => {
    expect(segment('7-SPL 1')).toBe('7-SPL%201');
    expect(segment('NDLS')).toBe('NDLS');
  });

  describe('retry', () => {
    it('retries once after a 5xx and succeeds', async () => {
      const { fetch, calls } = sequenceFetch([
        jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), 503),
        jsonResponse(okEnvelope({ value: 1 })),
      ]);
      await expect(clientWith(fetch).get('/x', {}, Thing)).resolves.toEqual({ value: 1 });
      expect(calls).toHaveLength(2);
    });

    it('gives up after the second 5xx', async () => {
      const { fetch, calls } = sequenceFetch([
        jsonResponse(errorEnvelope('INTERNAL_ERROR'), 500),
        jsonResponse(errorEnvelope('INTERNAL_ERROR'), 502),
        jsonResponse(okEnvelope({ value: 1 })),
      ]);
      await expect(clientWith(fetch).get('/x', {}, Thing)).rejects.toBeInstanceOf(UpstreamUnavailableError);
      expect(calls).toHaveLength(2);
    });

    it('retries once after a network failure', async () => {
      const { fetch, calls } = sequenceFetch([networkFailure, jsonResponse(okEnvelope({ value: 2 }))]);
      await expect(clientWith(fetch).get('/x', {}, Thing)).resolves.toEqual({ value: 2 });
      expect(calls).toHaveLength(2);
    });

    it('reports an unreachable upstream after two network failures', async () => {
      const { fetch, calls } = sequenceFetch([networkFailure, networkFailure]);
      const error = await clientWith(fetch).get('/x', {}, Thing).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UpstreamUnavailableError);
      expect((error as UpstreamUnavailableError).code).toBe('upstream_unavailable');
      expect((error as Error).message).toBe('The rail data provider could not be reached.');
      expect(calls).toHaveLength(2);
    });

    it('does not retry DB_SCHEMA_ERROR, as the docs ask', async () => {
      const { fetch, calls } = sequenceFetch([jsonResponse(errorEnvelope('DB_SCHEMA_ERROR'), 500)]);
      await expect(clientWith(fetch).get('/x', {}, Thing)).rejects.toBeInstanceOf(UpstreamUnavailableError);
      expect(calls).toHaveLength(1);
    });
  });

  it('aborts a request that exceeds the timeout, retries once, then fails', async () => {
    // Never answers; rejects only when the client's own timeout signal fires.
    const { fetch, calls } = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const error = await clientWith(fetch, { timeoutMs: 15 }).get('/slow', {}, Thing).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect((error as Error).message).toBe('The rail data provider took too long to respond.');
    expect(calls).toHaveLength(2);
  });

  describe('error typing (no retry on 4xx)', () => {
    it.each([
      [404, 'TRAIN_NOT_FOUND', NotFoundError, 'not_found'],
      [404, 'API:DATA_NOT_AVAILABLE', NotFoundError, 'not_found'],
      [422, 'TRAIN_NOT_RUNNING', NotFoundError, 'not_found'],
      [429, 'TOO_MANY_REQUESTS', RateLimitedError, 'rate_limited'],
      [400, 'VALIDATION_ERROR', BadRequestError, 'bad_request'],
      [403, 'HISTORICAL_NOT_INCLUDED', BadRequestError, 'bad_request'],
      [401, 'UNAUTHORIZED', UpstreamUnavailableError, 'upstream_unavailable'],
      [403, 'FORBIDDEN', UpstreamUnavailableError, 'upstream_unavailable'],
    ] as const)('maps %i %s', async (status, upstreamCode, errorClass, code) => {
      const { fetch, calls } = fakeFetch(() => jsonResponse(errorEnvelope(upstreamCode, 'Upstream says: secret detail'), status));
      const error = await clientWith(fetch).get('/x', {}, Thing).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(errorClass);
      expect((error as BadRequestError).code).toBe(code);
      // Upstream wording is never passed on to the app.
      expect((error as Error).message).not.toContain('secret detail');
      expect(calls).toHaveLength(1);
    });

    it('copes with an error body that is not JSON', async () => {
      const { fetch } = fakeFetch(() => new Response('<html>Bad gateway</html>', { status: 404 }));
      await expect(clientWith(fetch).get('/x', {}, Thing)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('unreadable success responses', () => {
    it.each([
      ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
      ['success: false with status 200', () => jsonResponse({ success: false, data: { value: 1 } })],
      ['a bare payload without the envelope', () => jsonResponse({ value: 1 })],
      ['data that does not match the schema', () => jsonResponse(okEnvelope({ value: 'seven' }))],
    ])('rejects %s without retrying', async (_name, respond) => {
      const { fetch, calls } = fakeFetch(respond);
      const error = await clientWith(fetch).get('/x', {}, Thing).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UpstreamUnavailableError);
      expect((error as Error).message).toBe('The rail data provider sent a response we could not read.');
      expect(calls).toHaveLength(1);
    });
  });

  it('logs the shape of a payload it cannot read, never its values', async () => {
    const logger = spyLogger();
    const { fetch } = fakeFetch(() =>
      jsonResponse(okEnvelope({ holder: 'A Passenger', '8524631907': { berth: 23 }, list: [{ coach: 'B4' }], none: null })),
    );
    await clientWith(fetch, { logger }).get('/x', {}, Thing).catch(() => undefined);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ shape: { holder: 'string', '##########': { berth: 'number' }, list: [{ coach: 'string' }], none: 'null' } }),
      expect.any(String),
    );
    expect(logger.lines()).not.toMatch(/A Passenger|B4|8524631907/);
  });

  describe('budget hooks', () => {
    it('calls beforeRequest for every attempt, retries included', async () => {
      const beforeRequest = vi.fn();
      const { fetch } = sequenceFetch([jsonResponse(errorEnvelope('X'), 503), jsonResponse(okEnvelope({ value: 1 }))]);
      await clientWith(fetch, { beforeRequest }).get('/x', {}, Thing);
      expect(beforeRequest).toHaveBeenCalledTimes(2);
    });

    it('sends nothing when beforeRequest refuses', async () => {
      const { fetch, calls } = fakeFetch(() => jsonResponse(okEnvelope({ value: 1 })));
      const client = clientWith(fetch, {
        beforeRequest: () => {
          throw new RateLimitedError();
        },
      });
      await expect(client.get('/x', {}, Thing)).rejects.toBeInstanceOf(RateLimitedError);
      expect(calls).toHaveLength(0);
    });

    it("reports the upstream's remaining monthly quota", async () => {
      const onQuotaRemaining = vi.fn();
      const { fetch } = sequenceFetch([
        jsonResponse(okEnvelope({ value: 1 }), 200, { 'X-RateLimit-Remaining-Month': '37' }),
        jsonResponse(okEnvelope({ value: 1 }), 200, { 'X-RateLimit-Remaining-Month': 'lots' }),
        jsonResponse(okEnvelope({ value: 1 })),
        jsonResponse(errorEnvelope('TOO_MANY_REQUESTS'), 429, { 'X-RateLimit-Remaining-Month': '0' }),
      ]);
      const client = clientWith(fetch, { onQuotaRemaining });
      await client.get('/x', {}, Thing);
      await client.get('/x', {}, Thing);
      await client.get('/x', {}, Thing);
      await client.get('/x', {}, Thing).catch(() => undefined);
      expect(onQuotaRemaining.mock.calls).toEqual([[37], [0]]);
    });
  });

  it('never logs a full PNR or the API key', async () => {
    const logger = spyLogger();
    const { fetch } = sequenceFetch([
      networkFailure,
      jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), 503),
      jsonResponse(errorEnvelope('NOT_FOUND'), 404),
      jsonResponse(okEnvelope({ value: 'wrong' })),
    ]);
    const client = clientWith(fetch, { logger });
    await client.get('/pnr/8524631907', {}, Thing).catch(() => undefined);
    await client.get('/pnr/8524631907/prediction', {}, Thing).catch(() => undefined);
    await client.get('/pnr/8524631907', {}, Thing).catch(() => undefined);

    const lines = logger.lines();
    expect(lines).toContain('/pnr/*******907');
    expect(lines).not.toContain('8524631907');
    expect(lines).not.toContain(API_KEY);
  });
});
