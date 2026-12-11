import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import type { Clock } from '../src/domain/time.js';
import type { Logger } from '../src/logger.js';

/** A clock that only moves when the test says so. */
export class TestClock implements Clock {
  private ms: number;

  constructor(iso: string) {
    this.ms = Date.parse(iso);
  }

  now(): number {
    return this.ms;
  }

  set(iso: string): void {
    this.ms = Date.parse(iso);
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A documented RailRadar example response (the whole envelope) saved under test/fixtures/railradar. */
export function loadFixture(name: string): { success: boolean; data: any; meta: unknown } {
  return JSON.parse(readFileSync(new URL(`./fixtures/railradar/${name}.json`, import.meta.url), 'utf8'));
}

/** Just the `data` member of a fixture, deep-cloned so a test may edit it. */
export function fixtureData(name: string): any {
  return structuredClone(loadFixture(name).data);
}

/**
 * An irctc.dev response body saved under test/fixtures/irctcdev, deep-cloned.
 * Real (trimmed) responses from December 10, 2026, except `doc-*`, which are
 * the documentation's examples.
 */
export function irctcFixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`./fixtures/irctcdev/${name}.json`, import.meta.url), 'utf8'));
}

/**
 * Serves the irctc.dev fixtures by path, like the real API would. Live status
 * of 12951 is the real "not started" answer; anything unknown is a 404.
 */
export function irctcFixtureFetch(overrides: Record<string, () => Response> = {}) {
  return fakeFetch((url) => {
    const path = url.pathname;
    for (const [pattern, respond] of Object.entries(overrides)) {
      if (new RegExp(pattern).test(path)) return respond();
    }
    const routes: Array<[RegExp, string]> = [
      [/^\/api\/v1\/trains\/search\/name$/, 'doc-search-name'],
      [/^\/api\/v1\/trains\/search$/, 'trains-between-mmct-ndls'],
      [/^\/api\/v1\/trains\/stations$/, 'stations-search'],
      [/^\/api\/v1\/trains\/cancelled$/, 'doc-cancelled'],
      [/^\/api\/v1\/trains\/12951$/, 'schedule-12951'],
      [/^\/api\/v1\/live\/station\/NDLS$/, 'station-live-ndls'],
      [/^\/api\/v1\/live\/12951$/, 'live-12951-not-started'],
      [/^\/api\/v1\/pnr\/\d{10}$/, 'doc-pnr'],
    ];
    const match = routes.find(([pattern]) => pattern.test(path));
    if (!match) return jsonResponse({ success: false, error: 'Not found', code: 'NOT_FOUND' }, 404);
    return jsonResponse(irctcFixture(match[1]));
  });
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

export const okEnvelope = (data: unknown): unknown => ({ success: true, data, meta: { source: 'database' } });

export const errorEnvelope = (code: string, message = 'nope'): unknown => ({
  success: false,
  error: { code, message },
  meta: { timestamp: '2026-11-02T19:00:00+05:30', traceId: 'c4b44917-8e67-4279-b1ff-97f22a5ec2ec' },
});

export interface RecordedCall {
  url: URL;
  init: RequestInit | undefined;
}

type Responder = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/**
 * An offline stand-in for `fetch`. Answers come from `responder`; every call is
 * recorded. Nothing in the test suite ever touches the network.
 */
export function fakeFetch(responder: Responder): { fetch: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    calls.push({ url, init });
    return responder(url, init);
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

/** A `fetch` that answers with the given responses in order (functions may throw to simulate network failure). */
export function sequenceFetch(steps: Array<Response | (() => Response | Promise<Response>)>) {
  let index = 0;
  return fakeFetch(() => {
    const step = steps[index];
    index += 1;
    if (step === undefined) throw new Error('fakeFetch: no more responses queued');
    return typeof step === 'function' ? step() : step;
  });
}

/** Serves the saved documentation examples by path, like the real API would. */
export function railRadarFixtureFetch() {
  return fakeFetch((url) => {
    const path = url.pathname.replace(/^\/v1/, '');
    const routes: Array<[RegExp, string]> = [
      [/^\/lookup\/search\/trains$/, 'search-trains'],
      [/^\/lookup\/search\/stations$/, 'search-stations'],
      [/^\/trains\/exceptions$/, 'exceptions'],
      [/^\/trains\/between\/[^/]+\/[^/]+$/, 'trains-between'],
      [/^\/trains\/[^/]+\/live$/, 'live'],
      [/^\/trains\/[^/]+\/route$/, 'route-geojson'],
      [/^\/trains\/[^/]+\/delay$/, 'delay'],
      [/^\/trains\/[^/]+\/coaches\/[^/]+$/, 'coach-position'],
      [/^\/trains\/[^/]+\/coaches$/, 'coaches'],
      [/^\/trains\/[^/]+$/, 'schedule'],
      [/^\/pnr\/\d{10}\/prediction$/, 'pnr-prediction'],
      [/^\/pnr\/\d{10}$/, 'pnr'],
      [/^\/stations\/[^/]+\/live$/, 'station-live'],
    ];
    const match = routes.find(([pattern]) => pattern.test(path));
    if (!match) return jsonResponse(errorEnvelope('NOT_FOUND'), 404);
    return jsonResponse(loadFixture(match[1]));
  });
}

export function spyLogger(): Logger & { lines: () => string } {
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return {
    ...logger,
    lines: () =>
      JSON.stringify([logger.debug.mock.calls, logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls]),
  };
}

/** A trimmed WeatherKit answer: current conditions and three hours from 06:00 UTC (11:30 IST). */
export function weatherKitAnswer(): unknown {
  return {
    currentWeather: {
      name: 'CurrentWeather',
      metadata: { attributionURL: 'https://developer.apple.com/weatherkit/data-source-attribution/', version: 1 },
      asOf: '2026-12-10T06:50:00Z',
      conditionCode: 'PartlyCloudy',
      temperature: 27.14,
      temperatureApparent: 28.4,
      precipitationIntensity: 0.004,
      humidity: 0.61,
    },
    forecastHourly: {
      name: 'HourlyForecast',
      hours: [
        { forecastStart: '2026-12-10T06:00:00Z', conditionCode: 'MostlyClear', temperature: 26.96, precipitationChance: 0.0 },
        { forecastStart: '2026-12-10T07:00:00Z', conditionCode: 'MixedRainAndSnow', temperature: 27.51, precipitationChance: 0.123 },
        { forecastStart: '2026-12-10T08:00:00Z', conditionCode: 'Drizzle', temperature: 26.04, precipitationChance: 0.6 },
      ],
    },
  };
}
