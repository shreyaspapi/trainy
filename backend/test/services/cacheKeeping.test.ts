import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RequestBudget } from '../../src/budget/RequestBudget.js';
import { MemoryBudgetStore } from '../../src/budget/stores.js';
import type { ProviderName } from '../../src/domain/contract.js';
import { UpstreamUnavailableError } from '../../src/domain/errors.js';
import type { Timetable } from '../../src/domain/model.js';
import type { Capability, RailProvider } from '../../src/providers/RailProvider.js';
import { CircuitBreaker } from '../../src/providers/router/CircuitBreaker.js';
import { ProviderRouter } from '../../src/providers/router/ProviderRouter.js';
import { MemoryCache } from '../../src/services/cache.js';
import { CacheSnapshot, isPersisted } from '../../src/services/CacheSnapshot.js';
import { DAY, HOUR, MINUTE, TestClock } from '../helpers.js';

const NOW = '2026-12-10T12:30:00+05:30';

function timetable(overrides: Partial<Timetable> = {}): Timetable {
  return {
    number: '12951',
    name: 'Mumbai Rajdhani',
    from: { code: 'MMCT', name: 'Mumbai Central' },
    to: { code: 'NDLS', name: 'New Delhi' },
    distanceKm: 1386,
    durationMinutes: 932,
    stops: [
      { code: 'MMCT', name: 'Mumbai Central', lat: 18.97, lon: 72.82, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 1020, platform: null },
      { code: 'NDLS', name: 'New Delhi', lat: 28.64, lon: 77.22, distanceKm: 1386, arrivalOffsetMinutes: 1952, departureOffsetMinutes: null, platform: null },
    ],
    formation: [],
    ...overrides,
  };
}

/** Each call to `getTimetable` runs `answer`, counted. */
function provider(name: ProviderName, answer: () => Promise<Timetable>): RailProvider & { count: () => number } {
  let calls = 0;
  return new Proxy({} as RailProvider & { count: () => number }, {
    get(_target, key) {
      if (key === 'name') return name;
      if (key === 'count') return () => calls;
      if (key === 'supports') return (capability: Capability) => capability === 'getTimetable';
      if (key === 'maxCacheTtlMs' || key === 'then') return undefined;
      if (key === 'getTimetable') {
        return async () => {
          calls += 1;
          return answer();
        };
      }
      return async () => {
        throw new UpstreamUnavailableError();
      };
    },
  });
}

describe('enrichment answers are kept and shared', () => {
  const complete = timetable({
    formation: ['ENG', 'A1', 'B1'],
    stops: timetable().stops.map((stop, index) => ({ ...stop, platform: String(index + 3), passing: [] })),
  });

  function setup(secondAnswer: () => Promise<Timetable>) {
    const clock = new TestClock(NOW);
    const first = provider('irctcdev', async () => timetable());
    const second = provider('railradar', secondAnswer);
    const entries = [first, second].map((p) => ({
      provider: p,
      budget: new RequestBudget({ limit: 100, store: new MemoryBudgetStore(), clock }),
      circuit: new CircuitBreaker({ clock, failureThreshold: 3, cooldownMs: MINUTE }),
    }));
    const cache = new MemoryCache({ clock, staleRetentionMs: 30 * DAY });
    const router = new ProviderRouter({ providers: entries, enrichCache: { cache, clock, ttlMs: 14 * DAY } });
    return { clock, first, second, router, cache };
  }

  it('asks the later provider once, then merges its kept answer for every later request', async () => {
    const { first, second, router, clock } = setup(async () => complete);
    for (let i = 0; i < 3; i += 1) {
      const result = await router.callSourced('getTimetable', '12951');
      expect(result.value.formation).toEqual(['ENG', 'A1', 'B1']);
      clock.advance(DAY);
    }
    expect(first.count()).toBe(3);
    expect(second.count()).toBe(1);
  });

  it('asks again after 14 days, and falls back to the old answer when it cannot', async () => {
    let up = true;
    const { second, router, clock } = setup(async () => {
      if (!up) throw new UpstreamUnavailableError();
      return complete;
    });
    await router.callSourced('getTimetable', '12951');
    clock.advance(15 * DAY);
    up = false;
    const result = await router.callSourced('getTimetable', '12951');
    expect(second.count()).toBe(2);
    expect(result.value.formation).toEqual(['ENG', 'A1', 'B1']);
  });

  it('keeps one answer per train', async () => {
    const { second, router } = setup(async () => complete);
    await router.callSourced('getTimetable', '12951');
    await router.callSourced('getTimetable', '12952');
    expect(second.count()).toBe(2);
  });
});

describe('MemoryCache entries for saving', () => {
  it('lists only the kept keys, and restores them with their own expiry', () => {
    const clock = new TestClock(NOW);
    const cache = new MemoryCache({ clock, staleRetentionMs: DAY });
    cache.set('timetable:12951', { a: 1 }, HOUR);
    cache.set('pnr:1234567890', { secret: true }, HOUR);
    const saved = cache.entriesFor(isPersisted);
    expect(saved.map(([key]) => key)).toEqual(['timetable:12951']);

    const later = new TestClock(NOW);
    later.advance(30 * MINUTE);
    const fresh = new MemoryCache({ clock: later, staleRetentionMs: DAY });
    expect(fresh.restore(saved)).toBe(1);
    const entry = fresh.get<{ a: number }>('timetable:12951');
    expect(entry?.value).toEqual({ a: 1 });
    // Still fresh for the rest of its hour, not a new hour.
    expect(entry?.expiresAt).toBe(saved[0]![1].expiresAt);

    // Past stale retention: dropped.
    const muchLater = new TestClock(NOW);
    muchLater.advance(2 * DAY);
    expect(new MemoryCache({ clock: muchLater, staleRetentionMs: DAY }).restore(saved)).toBe(0);
  });
});

describe('CacheSnapshot', () => {
  let dir: string;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('survives a restart, and never writes PNRs, live readings or boards', () => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-cache-'));
    const path = join(dir, 'provider-cache.json');
    const clock = new TestClock(NOW);
    const provider = new MemoryCache({ clock });
    const enrich = new MemoryCache({ clock });
    provider.set('timetable:12951', { stops: 8 }, DAY);
    provider.set('route:12951', [[72.8, 18.9]], 7 * DAY);
    provider.set('pnr:1234567890', { passenger: 'x' }, HOUR);
    provider.set('live:12951:2026-12-10', { at: 1 }, MINUTE);
    provider.set('board:NDLS', { rows: [] }, 5 * MINUTE);
    enrich.set('enrich:getTimetable:["12951"]', { passing: 211 }, 14 * DAY);

    const snapshot = new CacheSnapshot({ path, caches: { provider, enrich }, clock });
    // Not started: closing writes nothing.
    snapshot.stop();
    expect(existsSync(path)).toBe(false);
    snapshot.start();
    snapshot.stop();

    const text = readFileSync(path, 'utf8');
    expect(text).not.toContain('pnr:');
    expect(text).not.toContain('1234567890');
    expect(text).not.toContain('live:');
    expect(text).not.toContain('board:');

    const restartedProvider = new MemoryCache({ clock });
    const restartedEnrich = new MemoryCache({ clock });
    const restored = new CacheSnapshot({ path, caches: { provider: restartedProvider, enrich: restartedEnrich }, clock });
    expect(restored.load()).toBe(3);
    expect(restartedProvider.get('timetable:12951')?.value).toEqual({ stops: 8 });
    expect(restartedProvider.get('route:12951')).toBeDefined();
    expect(restartedEnrich.get('enrich:getTimetable:["12951"]')?.value).toEqual({ passing: 211 });
  });

  it('skips a missing or damaged file, and keys that must not be kept even if the file has them', () => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-cache-'));
    const path = join(dir, 'provider-cache.json');
    const clock = new TestClock(NOW);
    const cache = new MemoryCache({ clock });
    expect(new CacheSnapshot({ path, caches: { provider: cache }, clock }).load()).toBe(0);
    writeFileSync(path, '{not json');
    expect(new CacheSnapshot({ path, caches: { provider: cache }, clock }).load()).toBe(0);
    const entry = { value: 1, storedAt: clock.now(), expiresAt: clock.now() + HOUR };
    writeFileSync(path, JSON.stringify({ version: 1, savedAt: 0, caches: { provider: [['pnr:1', entry], ['search:trains:raj', entry], 'junk'] } }));
    expect(new CacheSnapshot({ path, caches: { provider: cache }, clock }).load()).toBe(1);
    expect(cache.get('pnr:1')).toBeUndefined();
  });
});
