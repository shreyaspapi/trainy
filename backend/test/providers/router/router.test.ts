import { describe, expect, it } from 'vitest';
import { RequestBudget } from '../../../src/budget/RequestBudget.js';
import { MemoryBudgetStore } from '../../../src/budget/stores.js';
import type { ProviderName } from '../../../src/domain/contract.js';
import {
  BadRequestError,
  NotFoundError,
  ProviderBlockedError,
  RateLimitedError,
  UnsupportedCapabilityError,
  UpstreamUnavailableError,
} from '../../../src/domain/errors.js';
import type { Timetable } from '../../../src/domain/model.js';
import type { Capability, RailProvider } from '../../../src/providers/RailProvider.js';
import { CircuitBreaker } from '../../../src/providers/router/CircuitBreaker.js';
import { timetableEnricher } from '../../../src/providers/router/enrich.js';
import { ProviderRouter, type RoutedProvider } from '../../../src/providers/router/ProviderRouter.js';
import { MemoryCache } from '../../../src/services/cache.js';
import { RailService } from '../../../src/services/RailService.js';
import { MINUTE, TestClock } from '../../helpers.js';

const NOW = '2026-12-10T12:30:00+05:30';

type Handler = (...args: any[]) => Promise<unknown>;

/** A provider whose every capability is a scripted handler, recording each call. */
function fakeProvider(name: ProviderName, handlers: Partial<Record<Capability, Handler>>, unsupported: Capability[] = []) {
  const calls: Capability[] = [];
  const provider = new Proxy({} as RailProvider & { calls: Capability[] }, {
    get(_target, key) {
      if (key === 'name') return name;
      if (key === 'calls') return calls;
      if (key === 'supports') return (capability: Capability) => !unsupported.includes(capability);
      if (key === 'maxCacheTtlMs' || key === 'then') return undefined;
      return async (...args: unknown[]) => {
        calls.push(key as Capability);
        const handler = handlers[key as Capability];
        if (!handler) throw new UpstreamUnavailableError();
        return handler(...args);
      };
    },
  });
  return provider;
}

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

interface Setup {
  clock: TestClock;
  router: ProviderRouter;
  entries: RoutedProvider[];
}

function setup(
  providers: RailProvider[],
  options: { budgets?: Partial<Record<ProviderName, number>>; order?: ConstructorParameters<typeof ProviderRouter>[0]['order']; enrich?: boolean } = {},
): Setup {
  const clock = new TestClock(NOW);
  const entries = providers.map((provider): RoutedProvider => {
    const limit = options.budgets?.[provider.name];
    return {
      provider,
      budget: limit === undefined ? undefined : new RequestBudget({ limit, store: new MemoryBudgetStore(), clock }),
      circuit: new CircuitBreaker({ clock, failureThreshold: 3, cooldownMs: MINUTE }),
    };
  });
  return { clock, entries, router: new ProviderRouter({ providers: entries, order: options.order, enrich: options.enrich }) };
}

const answer = (value: unknown): Handler => async () => value;
const fail = (error: Error): Handler => async () => {
  throw error;
};

describe('ProviderRouter', () => {
  it('asks providers in order and reports who answered', async () => {
    const first = fakeProvider('irctcdev', { searchStations: answer([{ code: 'NDLS', name: 'New Delhi' }]) });
    const second = fakeProvider('railradar', { searchStations: answer([]) });
    const { router } = setup([first, second]);
    expect(await router.callSourced('searchStations', 'ndls')).toEqual({ value: [{ code: 'NDLS', name: 'New Delhi' }], source: 'irctcdev' });
    expect(second.calls).toEqual([]);
    expect(router.name).toBe('irctcdev');
  });

  it('falls through on an upstream error or timeout', async () => {
    const first = fakeProvider('irctcdev', { searchStations: fail(new UpstreamUnavailableError('The rail data provider took too long to respond.')) });
    const second = fakeProvider('railradar', { searchStations: answer([{ code: 'NDLS', name: 'New Delhi' }]) });
    const { router } = setup([first, second]);
    expect((await router.callSourced('searchStations', 'ndls')).source).toBe('railradar');
  });

  it('falls through when the provider refuses our key or credits (401/402/403) and opens its circuit', async () => {
    const first = fakeProvider('irctcdev', { searchStations: fail(new ProviderBlockedError(10 * MINUTE)) });
    const second = fakeProvider('railradar', { searchStations: answer([]) });
    const { router, clock } = setup([first, second]);
    expect((await router.callSourced('searchStations', 'a')).source).toBe('railradar');
    expect(router.status()[0]!.circuit).toBe('open');
    // Not asked again while blocked, even past the normal one-minute cool-down.
    clock.advance(5 * MINUTE);
    await router.callSourced('searchStations', 'b');
    expect(first.calls).toHaveLength(1);
    clock.advance(6 * MINUTE);
    await router.callSourced('searchStations', 'c');
    expect(first.calls).toHaveLength(2);
  });

  it('falls through on a rate limit (429) without counting it as a failure', async () => {
    const first = fakeProvider('irctcdev', { searchStations: fail(new RateLimitedError()) });
    const second = fakeProvider('railradar', { searchStations: answer([]) });
    const { router } = setup([first, second]);
    for (let i = 0; i < 5; i += 1) expect((await router.callSourced('searchStations', 'x')).source).toBe('railradar');
    expect(router.status()[0]!.circuit).toBe('closed');
    expect(first.calls).toHaveLength(5);
  });

  it('skips a provider whose budget is spent without calling it', async () => {
    const first = fakeProvider('irctcdev', { searchStations: answer([]) });
    const second = fakeProvider('railradar', { searchStations: answer([]) });
    const { router } = setup([first, second], { budgets: { irctcdev: 0, railradar: 10 } });
    expect((await router.callSourced('searchStations', 'x')).source).toBe('railradar');
    expect(first.calls).toEqual([]);
  });

  it('answers rate_limited when every provider is out of budget', async () => {
    const { router } = setup([fakeProvider('irctcdev', {}), fakeProvider('railradar', {})], { budgets: { irctcdev: 0, railradar: 0 } });
    await expect(router.callSourced('searchStations', 'x')).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('skips providers that do not support a capability', async () => {
    const first = fakeProvider('irctcdev', {}, ['getRouteGeometry']);
    const second = fakeProvider('railradar', { getRouteGeometry: answer([[72.8, 18.9], [77.2, 28.6]]) });
    const { router } = setup([first, second]);
    expect(await router.callSourced('getRouteGeometry', '12951')).toEqual({ value: [[72.8, 18.9], [77.2, 28.6]], source: 'railradar' });
    expect(first.calls).toEqual([]);
    expect(router.supports('getRouteGeometry')).toBe(true);
  });

  it('falls through when a provider says "unsupported" for one particular call', async () => {
    const first = fakeProvider('irctcdev', { searchTrains: fail(new UnsupportedCapabilityError()) });
    const second = fakeProvider('railradar', { searchTrains: answer([{ number: '12951', name: 'Mumbai Rajdhani' }]) });
    const { router } = setup([first, second]);
    expect((await router.callSourced('searchTrains', '129')).source).toBe('railradar');
    expect(router.status()[0]!.circuit).toBe('closed');
  });

  it('says "unsupported" when no provider can answer', async () => {
    const { router } = setup([fakeProvider('irctcdev', {}, ['getPunctuality'])]);
    await expect(router.callSourced('getPunctuality', '12951')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    expect(router.supports('getPunctuality')).toBe(false);
  });

  it('treats "not found" as an answer: no fall-through, no failure', async () => {
    const first = fakeProvider('irctcdev', { getTimetable: fail(new NotFoundError('That train was not found.')) });
    const second = fakeProvider('railradar', { getTimetable: answer(timetable()) });
    const { router } = setup([first, second]);
    await expect(router.callSourced('getTimetable', '99999')).rejects.toBeInstanceOf(NotFoundError);
    expect(second.calls).toEqual([]);
    expect(router.status()[0]!.circuit).toBe('closed');
  });

  it('answers upstream_unavailable when every provider failed', async () => {
    const { router } = setup([
      fakeProvider('irctcdev', { searchStations: fail(new UpstreamUnavailableError()) }),
      fakeProvider('railradar', { searchStations: fail(new BadRequestError('no')) }),
    ]);
    await expect(router.callSourced('searchStations', 'x')).rejects.toBeInstanceOf(UpstreamUnavailableError);
  });

  it('falls through on a bug in a provider and still answers', async () => {
    const first = fakeProvider('irctcdev', { searchStations: fail(new TypeError('oops')) });
    const second = fakeProvider('railradar', { searchStations: answer([]) });
    const { router } = setup([first, second]);
    expect((await router.callSourced('searchStations', 'x')).source).toBe('railradar');
  });

  describe('circuit breaker', () => {
    it('opens after three failures in a row, skips the provider, then tries once after the cool-down', async () => {
      let healthy = false;
      const first = fakeProvider('irctcdev', {
        searchStations: async () => {
          if (!healthy) throw new UpstreamUnavailableError();
          return [];
        },
      });
      const second = fakeProvider('railradar', { searchStations: answer([]) });
      const { router, clock } = setup([first, second]);

      for (let i = 0; i < 3; i += 1) await router.callSourced('searchStations', `q${i}`);
      expect(router.status()[0]!.circuit).toBe('open');
      await router.callSourced('searchStations', 'skipped');
      expect(first.calls).toHaveLength(3);

      // Half-open after the cool-down: one trial; it fails, so open again.
      clock.advance(MINUTE);
      expect(router.status()[0]!.circuit).toBe('half_open');
      await router.callSourced('searchStations', 'trial');
      expect(first.calls).toHaveLength(4);
      expect(router.status()[0]!.circuit).toBe('open');

      // Next trial succeeds and closes the circuit.
      clock.advance(MINUTE);
      healthy = true;
      expect((await router.callSourced('searchStations', 'ok')).source).toBe('irctcdev');
      expect(router.status()[0]!.circuit).toBe('closed');
    });

    it('resets the failure count on success', async () => {
      let n = 0;
      const first = fakeProvider('irctcdev', {
        searchStations: async () => {
          n += 1;
          if (n % 3 === 0) return [];
          throw new UpstreamUnavailableError();
        },
      });
      const { router } = setup([first, fakeProvider('railradar', { searchStations: answer([]) })]);
      for (let i = 0; i < 9; i += 1) await router.callSourced('searchStations', 'x');
      expect(router.status()[0]!.circuit).toBe('closed');
    });

    it('lets only one trial request through while half-open', () => {
      const clock = new TestClock(NOW);
      const circuit = new CircuitBreaker({ clock, failureThreshold: 1, cooldownMs: MINUTE });
      circuit.failure();
      clock.advance(MINUTE);
      expect(circuit.tryAcquire()).toBe(true);
      expect(circuit.tryAcquire()).toBe(false);
      circuit.release();
      expect(circuit.tryAcquire()).toBe(true);
    });
  });

  describe('per-capability order', () => {
    it('uses the capability order where one is set, the default elsewhere', async () => {
      const first = fakeProvider('irctcdev', { getLiveStatus: answer(null), searchStations: answer([]) });
      const second = fakeProvider('railradar', { getLiveStatus: answer(null), searchStations: answer([]) });
      const { router } = setup([first, second], { order: { getLiveStatus: ['railradar', 'irctcdev'] } });
      expect((await router.callSourced('getLiveStatus', '12951')).source).toBe('railradar');
      expect((await router.callSourced('searchStations', 'x')).source).toBe('irctcdev');
    });

    it('can leave a capability to one provider only', async () => {
      const first = fakeProvider('irctcdev', {}, ['getRouteGeometry']);
      const second = fakeProvider('railradar', { getRouteGeometry: answer([]) });
      const { router } = setup([first, second], { order: { getRouteGeometry: ['irctcdev'] } });
      await expect(router.callSourced('getRouteGeometry', '12951')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
      expect(second.calls).toEqual([]);
    });
  });

  describe('enrichment', () => {
    const complete = timetable({
      formation: ['ENG', 'A1', 'B1'],
      stops: timetable().stops.map((stop, index) => ({ ...stop, platform: String(index + 3) })),
    });

    it('fills missing platforms and formation from a later provider with budget, keeping the first source', async () => {
      const first = fakeProvider('irctcdev', { getTimetable: answer(timetable()) });
      const second = fakeProvider('railradar', { getTimetable: answer(complete) });
      const { router } = setup([first, second], { budgets: { irctcdev: 10, railradar: 10 } });
      const result = await router.callSourced('getTimetable', '12951');
      expect(result.source).toBe('irctcdev');
      expect(result.value.formation).toEqual(['ENG', 'A1', 'B1']);
      expect(result.value.stops.map((stop) => stop.platform)).toEqual(['3', '4']);
      expect(result.value.name).toBe('Mumbai Rajdhani');
    });

    it('does not enrich when the later provider has no budget', async () => {
      const first = fakeProvider('irctcdev', { getTimetable: answer(timetable()) });
      const second = fakeProvider('railradar', { getTimetable: answer(complete) });
      const { router } = setup([first, second], { budgets: { irctcdev: 10, railradar: 0 } });
      expect((await router.callSourced('getTimetable', '12951')).value.formation).toEqual([]);
      expect(second.calls).toEqual([]);
    });

    it('does not enrich a complete answer, nor when switched off', async () => {
      const second = fakeProvider('railradar', { getTimetable: answer(complete) });
      await setup([fakeProvider('irctcdev', { getTimetable: answer(complete) }), second]).router.callSourced('getTimetable', '1');
      await setup([fakeProvider('irctcdev', { getTimetable: answer(timetable()) }), second], { enrich: false }).router.callSourced('getTimetable', '1');
      expect(second.calls).toEqual([]);
    });

    it('keeps the first answer when enrichment fails', async () => {
      const first = fakeProvider('irctcdev', { getTimetable: answer(timetable()) });
      const second = fakeProvider('railradar', { getTimetable: fail(new UpstreamUnavailableError()) });
      const result = await setup([first, second]).router.callSourced('getTimetable', '12951');
      expect(result).toMatchObject({ source: 'irctcdev', value: { formation: [] } });
    });

    it('never overwrites what the first provider has, and ignores a different train', () => {
      const own = timetable({ formation: ['ENG', 'X1'], stops: timetable().stops.map((stop) => ({ ...stop, platform: '1' })) });
      expect(timetableEnricher.merge(own, complete)).toEqual(own);
      expect(timetableEnricher.merge(timetable(), { ...complete, number: '12952' })).toEqual(timetable());
    });

    it('brings in the stations without a stop, moved onto the first provider’s distances', () => {
      const point = (code: string, distanceKm: number) => ({ code, name: code, lat: null, lon: null, distanceKm });
      const [mmct, ndls] = timetable().stops as [Timetable['stops'][number], Timetable['stops'][number]];
      // The other provider measures the line 1% longer and halts at Kota, where the first does not.
      const other = timetable({
        stops: [
          { ...mmct, passing: [point('BVI', 30.3), point('BRC', 395.9)] },
          { ...mmct, code: 'KOTA', name: 'Kota Jn', lat: 25.18, lon: 75.85, distanceKm: 928.2, passing: [point('MTJ', 1373.3)] },
          { ...ndls, distanceKm: 1399.9 },
        ],
      });
      const merged = timetableEnricher.merge(timetable(), other);
      expect(merged.stops.map((stop) => stop.code)).toEqual(['MMCT', 'NDLS']);
      expect(merged.stops[0]!.passing).toEqual([point('BVI', 30), point('BRC', 392), { code: 'KOTA', name: 'Kota Jn', lat: 25.18, lon: 75.85, distanceKm: 919 }, point('MTJ', 1359.7)]);
      expect(merged.stops[1]!.passing).toBeUndefined();

      // Stations the first provider already lists are kept as they are.
      const own = timetable({ stops: [{ ...mmct, passing: [point('ST', 263)] }, ndls] });
      expect(timetableEnricher.merge(own, other).stops[0]!.passing).toEqual([point('ST', 263)]);
      // Without distances at both ends nothing can be placed.
      const blind = timetable({ stops: [{ ...other.stops[0]!, distanceKm: null }, ...other.stops.slice(1)] });
      expect(timetableEnricher.merge(timetable(), blind).stops[0]!.passing).toBeUndefined();
    });

    it('is cached with the answer: a second request costs nothing', async () => {
      const clock = new TestClock(NOW);
      const first = fakeProvider('irctcdev', {
        getTimetable: answer(timetable()),
        getRouteGeometry: fail(new UnsupportedCapabilityError()),
        getLiveStatus: answer(null),
      });
      const second = fakeProvider('railradar', {
        getTimetable: answer(complete),
        getRouteGeometry: answer([]),
        getLiveStatus: answer(null),
      });
      const entries = [first, second].map((provider) => ({ provider, circuit: new CircuitBreaker({ clock }) }));
      const rail = new RailService({ provider: new ProviderRouter({ providers: entries }), cache: new MemoryCache({ clock }), clock });

      const one = await rail.getTrain('12951', '2026-12-10');
      expect(one.data.formation).toEqual(['ENG', 'A1', 'B1']);
      expect(one.source).toBe('irctcdev');
      const two = await rail.getTrain('12951', '2026-12-10');
      expect(two.data.formation).toEqual(['ENG', 'A1', 'B1']);
      expect(second.calls.filter((call) => call === 'getTimetable')).toHaveLength(1);
      // The formation came with the enriched timetable: no separate formation request.
      expect([...first.calls, ...second.calls]).not.toContain('getFormation');
    });
  });

  it('never answers with a provider it was not given (no sample fallback)', async () => {
    const only = fakeProvider('irctcdev', { searchStations: fail(new UpstreamUnavailableError()) });
    const { router } = setup([only]);
    await expect(router.callSourced('searchStations', 'ndls')).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(router.status().map((status) => status.name)).toEqual(['irctcdev']);
  });

  it('reports every provider with budget and circuit', () => {
    const { router } = setup([fakeProvider('irctcdev', {}), fakeProvider('railradar', {})], { budgets: { irctcdev: 10_000 } });
    expect(router.status()).toEqual([
      { name: 'irctcdev', budget: { used: 0, limit: 10_000 }, circuit: 'closed' },
      { name: 'railradar', budget: null, circuit: 'closed' },
    ]);
  });
});
