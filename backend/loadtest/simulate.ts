/**
 * Upstream-cost simulation. N app users keep Trainy open for one simulated
 * hour and refresh at the app's real cadence (every 90 s while one of their
 * trains is moving, otherwise every 10 min). Their requests go through the
 * real RailService (live refresh policy, projection, TTLs), cache,
 * ProviderRouter, circuit breakers and budgets.
 *
 * Each provider is a counting wrapper that plays irctc.dev or RailRadar over a
 * synthetic network: every train number has its own daily timetable (departure
 * time, length, stops, a fixed delay) and live readings consistent with it, so
 * the refresh policy sees trains that are about to leave, running, on long
 * stretches, or done. PNRs, boards, search and punctuality map onto the sample
 * data. The wrapper declares the capabilities the real provider supports and,
 * for irctc.dev, returns a timetable without platforms or coach order (so
 * enrichment happens as it would). Every call it counts is one paid upstream
 * request. Nothing leaves the machine.
 *
 *   npx tsx loadtest/simulate.ts            # 1k and 10k users
 *   npx tsx loadtest/simulate.ts 2000       # one size
 */
import { RequestBudget } from '../src/budget/RequestBudget.js';
import { MemoryBudgetStore } from '../src/budget/stores.js';
import type { BoardHours } from '../src/domain/contract.js';
import { AppError, UnsupportedCapabilityError } from '../src/domain/errors.js';
import type { LiveSnapshot, LiveStopUpdate, Timetable } from '../src/domain/model.js';
import type { LiveRefreshPolicy } from '../src/domain/refresh.js';
import { MINUTE_MS, addDays, istDateOf, offsetToMs, toIstIso, type Clock } from '../src/domain/time.js';
import { IRCTCDEV_UNSUPPORTED } from '../src/providers/irctcdev/IrctcDevProvider.js';
import type { Capability, RailProvider } from '../src/providers/RailProvider.js';
import { CircuitBreaker } from '../src/providers/router/CircuitBreaker.js';
import { ProviderRouter, type RoutedProvider } from '../src/providers/router/ProviderRouter.js';
import { SAMPLE_BOARDS, SAMPLE_PNRS } from '../src/providers/sample/data.js';
import { SAMPLE_TRAIN_NUMBERS, SampleProvider } from '../src/providers/sample/SampleProvider.js';
import { CachedFetcher } from '../src/services/CachedFetcher.js';
import { MemoryCache } from '../src/services/cache.js';
import { RailService, TTL } from '../src/services/RailService.js';

/** Hour simulated: mid-month, mid-morning IST, so pacing has half a month of allowance. */
const START = Date.parse('2026-12-15T09:00:00+05:30');

// ---- Assumptions (state them in any report) ----
/** Trains a user might follow. Indian Railways runs ~3,500 long-distance trains a day. */
const CATALOGUE = 3000;
/** Stations whose live board users open. */
const STATIONS = 300;
const TRAINS_PER_USER = 2;
/** Share of followed trains that are running during the hour. */
const RUNNING_SHARE = 0.5;
/** Share of followed trains with a PNR saved. */
const PNR_SHARE = 0.4;
/** Per user per hour: opens a train sheet (punctuality), a station board, a search. */
const PUNCTUALITY_PER_HOUR = 1;
const BOARD_PER_HOUR = 0.3;
const SEARCH_PER_HOUR = 0.3;
const HOUR_S = 3600;
/** Rupees per upstream call: irctc.dev ₹99 per 100k (₹0.99 per 1k), RailRadar ~₹30 per 1k. */
const RUPEES_PER_CALL = { irctcdev: 0.99 / 1000, railradar: 30 / 1000 } as const;
/** Short-lived calls: the measured hour is taken to repeat all day, every day (an upper bound). */
const HOURS_PER_MONTH = 24 * 30;

class SimClock implements Clock {
  constructor(public ms: number) {}
  now(): number {
    return this.ms;
  }
}

/** Deterministic random numbers, so runs are comparable. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Zipf-distributed index in [0, n): a few very popular items, a long tail. */
function zipf(n: number, s: number, random: () => number): () => number {
  const weights = Array.from({ length: n }, (_, i) => 1 / Math.pow(i + 1, s));
  const total = weights.reduce((a, b) => a + b, 0);
  const cumulative: number[] = [];
  let sum = 0;
  for (const w of weights) cumulative.push((sum += w / total));
  return () => {
    const r = random();
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cumulative[mid] as number) < r) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

const hash = (text: string): number => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const pick = <T>(list: readonly T[], key: string): T => list[hash(key) % list.length] as T;

type Upstream = keyof typeof RUPEES_PER_CALL;

/**
 * A daily train per number: leaves at a random time of day, runs 4-30 h with
 * a halt every 20-120 min (60 km/h between halts) and keeps one delay of
 * 0-60 min all the way. Seeded by the number, so every run sees the same network.
 */
class SyntheticNetwork {
  private readonly trains = new Map<string, { timetable: Timetable; delay: number }>();

  private train(number: string) {
    let train = this.trains.get(number);
    if (!train) {
      const random = rng(hash(number));
      const departure = Math.floor(random() * 1440);
      const duration = 240 + Math.floor(random() * 1560);
      const minutes = [0];
      while ((minutes.at(-1) as number) < duration - 20) minutes.push(Math.min(duration, (minutes.at(-1) as number) + 20 + Math.floor(random() * 100)));
      if ((minutes.at(-1) as number) !== duration) minutes.push(duration);
      const stops = minutes.map((minute, index) => ({
        code: `S${number}${index}`,
        name: `Stop ${index}`,
        lat: 20 + minute / 120,
        lon: 75,
        distanceKm: minute,
        arrivalOffsetMinutes: index === 0 ? null : departure + minute,
        departureOffsetMinutes: index === minutes.length - 1 ? null : departure + minute + (index === 0 ? 0 : 2),
        platform: '1',
      }));
      const timetable: Timetable = {
        number,
        name: `Train ${number}`,
        from: { code: stops[0]!.code, name: stops[0]!.name },
        to: { code: stops.at(-1)!.code, name: stops.at(-1)!.name },
        distanceKm: duration,
        durationMinutes: duration,
        stops,
        formation: ['ENG', 'A1', 'B1'],
      };
      train = { timetable, delay: Math.floor(random() * 60) };
      this.trains.set(number, train);
    }
    return train;
  }

  timetable(number: string): Timetable {
    return this.train(number).timetable;
  }

  live(number: string, date: string, nowMs: number): LiveSnapshot {
    const { timetable, delay } = this.train(number);
    const at = (offset: number | null) => (offset === null ? null : offsetToMs(date, offset) + delay * MINUTE_MS);
    const stops = timetable.stops.map((stop, index): LiveStopUpdate => {
      const arrival = at(stop.arrivalOffsetMinutes);
      const departure = at(stop.departureOffsetMinutes);
      const left = index === timetable.stops.length - 1 ? arrival : departure;
      const state = left !== null && left <= nowMs ? 'departed' : arrival !== null && arrival <= nowMs ? 'at_station' : 'upcoming';
      return {
        code: stop.code,
        state,
        expectedArrival: arrival === null ? null : toIstIso(arrival),
        expectedDeparture: departure === null ? null : toIstIso(departure),
        delayMinutes: delay,
        platform: null,
      };
    });
    const moved = stops.filter((stop) => stop.state !== 'upcoming').length;
    const status = moved === 0 ? 'not_started' : stops.at(-1)!.state === 'departed' ? 'arrived' : 'running';
    const here = timetable.stops[Math.max(0, moved - 1)]!;
    return {
      startDate: date,
      status,
      lat: here.lat,
      lon: here.lon,
      speedKmh: status === 'running' ? 60 : null,
      delayMinutes: delay,
      lastStationCode: here.code,
      nextStationCode: timetable.stops[Math.min(moved, timetable.stops.length - 1)]!.code,
      description: null,
      updatedAt: toIstIso(nowMs),
      stops,
    };
  }
}

/** Counts provider calls (= paid upstream requests) and maps any input onto the network or sample data. */
class CountingProvider implements RailProvider {
  readonly calls = new Map<string, number>();
  /** Distinct resources asked for, per kind of call. */
  readonly keys = new Map<string, Set<string>>();
  total = 0;
  private readonly boards = Object.keys(SAMPLE_BOARDS);

  constructor(
    readonly name: Upstream,
    private readonly inner: SampleProvider,
    private readonly network: SyntheticNetwork,
    private readonly clock: Clock,
    private readonly budget?: RequestBudget,
  ) {}

  supports(capability: Capability): boolean {
    return this.name === 'railradar' || !IRCTCDEV_UNSUPPORTED.has(capability);
  }

  private async count<T>(method: string, run: () => Promise<T>, key = ''): Promise<T> {
    this.budget?.consume(); // like the clients' beforeRequest
    this.total += 1;
    this.calls.set(method, (this.calls.get(method) ?? 0) + 1);
    if (!this.keys.has(method)) this.keys.set(method, new Set());
    this.keys.get(method)!.add(key);
    return run();
  }

  private train = (n: string) => pick(SAMPLE_TRAIN_NUMBERS, n);
  private get irctc() {
    return this.name === 'irctcdev';
  }

  searchTrains = (q: string) => {
    if (this.irctc && /\d/.test(q) && !/^\d{5}$/.test(q)) return Promise.reject(new UnsupportedCapabilityError());
    return this.count('search', () => this.inner.searchTrains(q), q);
  };
  searchStations = (q: string) => this.count('search', () => this.inner.searchStations(q), `s:${q}`);
  getTimetable = (n: string) =>
    this.count('timetable', async () => {
      const timetable = this.network.timetable(n);
      // irctc.dev's schedule has no platforms and no coach order.
      return this.irctc ? { ...timetable, formation: [], stops: timetable.stops.map((stop) => ({ ...stop, platform: null })) } : timetable;
    }, n);
  getRouteGeometry = (n: string) =>
    this.count('route', async () => this.network.timetable(n).stops.map((stop): [number, number] => [stop.lon as number, stop.lat as number]), n);
  // The service always names the run now, so one request per reading.
  getLiveStatus = (n: string, date?: string) =>
    this.count('live', async () => this.network.live(n, date ?? istDateOf(this.clock.now()), this.clock.now()), `${n}:${date}`);
  getFormation = (n: string) => this.count('formation', () => this.inner.getFormation(this.train(n)), n);
  getPnrStatus = (p: string) => this.count('pnr', () => this.inner.getPnrStatus(pick(SAMPLE_PNRS, p).pnr), p);
  getPnrPrediction = (p: string) => this.count('pnr prediction', () => this.inner.getPnrPrediction(pick(SAMPLE_PNRS, p).pnr), p);
  getStationBoard = (code: string, hours: BoardHours) =>
    this.count('board', () => this.inner.getStationBoard(pick(this.boards, code), hours), code);
  getTrainsBetween = (from: string, to: string, date: string) =>
    this.count('between', () => this.inner.getTrainsBetween(from, to, date));
  getPunctuality = (n: string) => this.count('punctuality', () => this.inner.getPunctuality(this.train(n)), n);
  getDisruptions = () => this.count('disruptions', () => this.inner.getDisruptions());
}

interface Plan {
  monthly: number;
  perMinute: number;
}

interface Scenario {
  label: string;
  /** Providers in router order. */
  providers: Upstream[];
  /** Upstream plan per provider, enforced by RequestBudget; uncapped when absent. */
  plans?: Partial<Record<Upstream, Plan>>;
  liveRefresh?: Partial<LiveRefreshPolicy>;
  pnrPrediction?: boolean;
  ttl?: Partial<Record<keyof typeof TTL, number>>;
  /** The PNR rules before this change: status every 10 min (2 h once charted), a new chance every 10 min. */
  legacyPnr?: boolean;
  enrich?: boolean;
  order?: ConstructorParameters<typeof ProviderRouter>[0]['order'];
}

interface Outcome {
  /** App requests in the measured (second) hour, and how they were served. */
  requests: number;
  fresh: number;
  stale: number;
  failed: number;
  /** Upstream calls per kind in the measured hour. */
  byMethod: Record<Upstream, Record<string, number>>;
  /** Distinct resources per kind over both hours. */
  distinct: Record<Upstream, Record<string, number>>;
  cpuMs: number;
  cacheEntries: number;
}

async function run(users: number, scenario: Scenario): Promise<Outcome> {
  const clock = new SimClock(START);
  const network = new SyntheticNetwork();
  const random = rng(42);
  const trainOf = zipf(CATALOGUE, 1.0, random);
  const stationOf = zipf(STATIONS, 1.0, random);

  const counters = scenario.providers.map((name) => {
    const plan = scenario.plans?.[name];
    const budget = plan
      ? new RequestBudget({
          limit: plan.monthly,
          store: new MemoryBudgetStore(),
          clock,
          perMinute: plan.perMinute,
          paceBurst: Math.max(20, Math.ceil(plan.monthly * 0.03)),
        })
      : undefined;
    return { counter: new CountingProvider(name, new SampleProvider(clock), network, clock, budget), budget };
  });
  const entries = counters.map(
    ({ counter, budget }): RoutedProvider => ({ provider: counter, budget, circuit: new CircuitBreaker({ clock }) }),
  );
  const router = new ProviderRouter({ providers: entries, enrich: scenario.enrich ?? true, order: scenario.order });

  const cache = new MemoryCache({ clock, maxEntries: 50_000 });
  const rail = new RailService({
    provider: router,
    cache,
    clock,
    ttl: { ...TTL, ...scenario.ttl },
    liveRefresh: scenario.liveRefresh,
    pnrPrediction: scenario.pnrPrediction ?? false,
  });

  const legacy = new CachedFetcher({ cache: new MemoryCache({ clock, maxEntries: 50_000 }), clock });
  const legacyPnr = async (pnr: string) => {
    const status = await legacy.fetch(`pnr:${pnr}`, (value) => (value.chartPrepared ? 2 * 3_600_000 : 600_000), () => router.getPnrStatus(pnr));
    if (status.value.passengers.some((passenger) => !passenger.confirmed)) {
      await legacy.fetch(`pnr-prediction:${pnr}`, 600_000, () => router.getPnrPrediction(pnr));
    }
    return status;
  };

  const today = istDateOf(clock.now());
  const people = Array.from({ length: users }, (_, u) => {
    const trips = Array.from({ length: TRAINS_PER_USER }, (_, t) => {
      const number = String(10000 + trainOf());
      const running = random() < RUNNING_SHARE;
      return {
        number,
        // "Running" trips are followed without a date (the run on the way, or the next one);
        // upcoming trips are days away, so no live data is read for them.
        date: running ? undefined : addDays(today, 3),
        pnr: random() < PNR_SHARE ? String(1_000_000_000 + u * 10 + t) : undefined,
      };
    });
    const moving = trips.some((trip) => trip.date === undefined);
    return { trips, every: moving ? 90 : 600, next: Math.floor(random() * (moving ? 90 : 600)) };
  });

  const outcome: Outcome = {
    requests: 0,
    fresh: 0,
    stale: 0,
    failed: 0,
    byMethod: { irctcdev: {}, railradar: {} },
    distinct: { irctcdev: {}, railradar: {} },
    cpuMs: 0,
    cacheEntries: 0,
  };
  const ask = async (call: () => Promise<{ stale: boolean }>) => {
    outcome.requests += 1;
    try {
      const result = await call();
      if (result.stale) outcome.stale += 1;
      else outcome.fresh += 1;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      outcome.failed += 1;
    }
  };
  /** Search text the way people type it: letters of a train or station name. */
  const searchText = (n: number) => `q${n.toString(26).replace(/\d/g, (d) => 'abcdefghij'[Number(d)] as string)}`;

  const start = START;
  const cpuStart = process.cpuUsage();
  // The first hour warms the cache up and is not counted.
  let warmUp: Map<string, number>[] = [];
  for (let second = 0; second < 2 * HOUR_S; second += 1) {
    if (second === HOUR_S) {
      warmUp = counters.map(({ counter }) => new Map(counter.calls));
      Object.assign(outcome, { requests: 0, fresh: 0, stale: 0, failed: 0 });
    }
    clock.ms = start + second * 1000;
    for (const person of people) {
      if (second >= person.next) {
        person.next += person.every;
        for (const trip of person.trips) {
          if (trip.pnr) await ask(() => (scenario.legacyPnr ? legacyPnr(trip.pnr as string) : rail.getPnr(trip.pnr as string)));
          await ask(() => rail.getTrain(trip.number, trip.date));
        }
      }
    }
    // Occasional screens, spread evenly over the hour.
    const perSecond = users / HOUR_S;
    for (let i = 0; i < Math.round(perSecond * PUNCTUALITY_PER_HOUR + random() - 0.5); i += 1) {
      await ask(() => rail.getPunctuality(String(10000 + trainOf())));
    }
    for (let i = 0; i < Math.round(perSecond * BOARD_PER_HOUR + random() - 0.5); i += 1) {
      await ask(() => rail.getStationBoard(`S${stationOf()}`, 'departures', 4 as BoardHours));
    }
    for (let i = 0; i < Math.round(perSecond * SEARCH_PER_HOUR + random() - 0.5); i += 1) {
      await ask(() => rail.searchTrains(searchText(trainOf() % 500)));
    }
  }
  const cpu = process.cpuUsage(cpuStart);
  outcome.cpuMs = (cpu.user + cpu.system) / 1000;
  counters.forEach(({ counter }, index) => {
    outcome.byMethod[counter.name] = Object.fromEntries(
      [...counter.calls].map(([method, calls]) => [method, calls - (warmUp[index]?.get(method) ?? 0)]),
    );
    outcome.distinct[counter.name] = Object.fromEntries([...counter.keys].map(([method, keys]) => [method, keys.size]));
  });
  outcome.cacheEntries = cache.size;
  return outcome;
}

const ROUTER: Upstream[] = ['irctcdev', 'railradar'];
/** The defaults: IRCTCDEV_MONTHLY_BUDGET=10000, RAILRADAR_MONTHLY_BUDGET=100, 10 requests a minute each. */
const DEFAULT_PLANS: NonNullable<Scenario['plans']> = {
  irctcdev: { monthly: 10_000, perMinute: 10 },
  railradar: { monthly: 100, perMinute: 10 },
};
const SCENARIOS: Scenario[] = [
  {
    // Phase 1 rules: live every 60 s from 48 h before departure, PNR every 10 min with a
    // chance every 10 min, boards 2 min, route and coaches 24 h, punctuality 6 h.
    label: 'BEFORE: router with the previous rules',
    providers: ROUTER,
    liveRefresh: { baseMs: 60_000, maxMs: 60_000, leadMs: 48 * 3_600_000 },
    ttl: { stationBoard: 120_000, route: 24 * 3_600_000, formation: 24 * 3_600_000, punctuality: 6 * 3_600_000 },
    legacyPnr: true,
  },
  { label: 'AFTER: router defaults (demand, uncapped)', providers: ROUTER },
  { label: 'AFTER: router defaults within the default budgets', providers: ROUTER, plans: DEFAULT_PLANS },
  { label: 'AFTER: router, PNR_PREDICTION=on', providers: ROUTER, pnrPrediction: true },
  { label: 'AFTER: RailRadar only', providers: ['railradar'] },
];

/** Kinds read at least every 30 min whatever the settings: the measured hour is their steady state. */
const SHORT_LIVED = new Set(['live', 'pnr', 'board']);

/** Lifetime of a kind of call under a scenario, in hours. */
function ttlHours(scenario: Scenario, method: string): number {
  // A chance is asked again when a passenger's status changes: taken as once a day.
  if (method === 'pnr prediction') return scenario.legacyPnr ? 1 / 6 : 24;
  const ttl = { ...TTL, ...scenario.ttl };
  const byMethod: Record<string, number> = {
    timetable: ttl.schedule,
    route: ttl.route,
    formation: ttl.formation,
    search: ttl.search,
    punctuality: ttl.punctuality,
    disruptions: ttl.disruptions,
    between: ttl.between,
  };
  return (byMethod[method] ?? 24 * 3_600_000) / 3_600_000;
}

/** Distinct values among `draws` samples: how many keys a day of random lookups touches. */
function distinctDraws(draws: number, sample: () => number): number {
  const seen = new Set<number>();
  for (let i = 0; i < draws; i += 1) seen.add(sample());
  return seen.size;
}

/**
 * Upstream calls a month, per kind. Kinds that live an hour or less: the
 * measured hour × 720. Longer-lived kinds: each distinct resource once per
 * lifetime, all month. The trains and PNRs people follow are taken to be the
 * same every day; punctuality and search, looked up at random, are counted
 * over one lifetime's worth of lookups (capped at a day).
 */
function monthlyCalls(users: number, name: Upstream, o: Outcome, scenario: Scenario): Record<string, number> {
  const random = rng(7);
  const trainOf = zipf(CATALOGUE, 1.0, random);
  const perWindow: Record<string, (hours: number) => number> = {
    punctuality: (hours) => distinctDraws(users * PUNCTUALITY_PER_HOUR * hours, trainOf),
    search: (hours) => distinctDraws(users * SEARCH_PER_HOUR * hours, () => trainOf() % 500),
  };
  const result: Record<string, number> = {};
  for (const [method, calls] of Object.entries(o.byMethod[name])) {
    const hours = ttlHours(scenario, method);
    if (SHORT_LIVED.has(method) || hours <= 1) {
      result[method] = calls * HOURS_PER_MONTH;
      continue;
    }
    if ((o.distinct[name][method] ?? 0) === 0) continue;
    const window = perWindow[method];
    const keys = window ? window(Math.min(hours, 24)) : (o.distinct[name][method] ?? 0);
    result[method] = Math.round(keys * (HOURS_PER_MONTH / hours));
  }
  return result;
}

const rupees = (value: number): number => Math.round(value);
const sizes = process.argv[2] ? [Number(process.argv[2])] : [1000, 10000];
const rows: Record<string, string | number>[] = [];
const splits: Record<string, string | number>[] = [];
for (const users of sizes) {
  for (const scenario of SCENARIOS) {
    const o = await run(users, scenario);
    const monthly = {} as Record<Upstream, number>;
    const byKind = {} as Record<Upstream, Record<string, number>>;
    for (const name of ['irctcdev', 'railradar'] as const) {
      byKind[name] = monthlyCalls(users, name, o, scenario);
      const total = Object.values(byKind[name]).reduce((a, b) => a + b, 0);
      // A capped provider never goes past its monthly budget.
      monthly[name] = Math.min(total, scenario.plans?.[name]?.monthly ?? Infinity);
    }
    rows.push({
      users,
      scenario: scenario.label,
      'irctcdev calls/month': monthly.irctcdev,
      'railradar calls/month': monthly.railradar,
      '₹/month irctcdev': rupees(monthly.irctcdev * RUPEES_PER_CALL.irctcdev),
      '₹/month railradar': rupees(monthly.railradar * RUPEES_PER_CALL.railradar),
      '₹/month total': rupees(monthly.irctcdev * RUPEES_PER_CALL.irctcdev + monthly.railradar * RUPEES_PER_CALL.railradar),
      'app requests/h': o.requests,
      'fresh %': +((100 * o.fresh) / o.requests).toFixed(1),
      'stale %': +((100 * o.stale) / o.requests).toFixed(1),
      'failed %': +((100 * o.failed) / o.requests).toFixed(1),
      'cpu s': +(o.cpuMs / 1000).toFixed(1),
    });
    if (scenario.label.startsWith('BEFORE') || scenario.label.startsWith('AFTER: router defaults (demand')) {
      const methods = new Set([...Object.keys(byKind.irctcdev), ...Object.keys(byKind.railradar)]);
      for (const method of [...methods].sort()) {
        splits.push({
          users,
          rules: scenario.label.startsWith('BEFORE') ? 'before' : 'after',
          call: method,
          'irctcdev /month': byKind.irctcdev[method] ?? 0,
          'railradar /month': byKind.railradar[method] ?? 0,
        });
      }
    }
    console.error(`done: ${users} users, ${scenario.label}`);
  }
}
console.log('Calls a month: the second simulated hour × 720 for live, PNR and boards; one call per resource per lifetime for the rest.');
console.log('Prices: irctc.dev ₹0.99 per 1k calls, RailRadar ₹30 per 1k calls.');
console.table(rows);
console.log('Upstream calls a month by kind, before and after (uncapped):');
console.table(splits);
console.log(JSON.stringify({ rows, splits }));
