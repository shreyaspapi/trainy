/**
 * Composition root: turns a `Config` into the object graph `buildApp` needs.
 * This is the only place that knows which providers exist and in what order.
 *
 * Providers: every real provider whose API key is set, in `PROVIDER_ORDER`,
 * behind a `ProviderRouter`, each with its own request budget and circuit
 * breaker. The sample provider is used only when no key is set at all, and
 * never in production, so a failing real provider is never answered with
 * sample data.
 */
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { FileAccountRepository, type AccountRepository } from './accounts/AccountRepository.js';
import { buildAdminStats } from './admin/AdminStats.js';
import { UsageTracker } from './admin/UsageTracker.js';
import { AccountService } from './accounts/AccountService.js';
import {
  AppleRestRevoker,
  JwksAppleIdentityVerifier,
  type AppleIdentityVerifier,
  type AppleTokenRevoker,
} from './accounts/AppleIdentity.js';
import { RequestBudget, type BudgetStore } from './budget/RequestBudget.js';
import { JsonFileBudgetStore } from './budget/stores.js';
import type { Config } from './config.js';
import type { ProviderName } from './domain/contract.js';
import { DAY_MS, systemClock, type Clock } from './domain/time.js';
import type { AppDeps } from './http/app.js';
import { IrctcDevClient } from './providers/irctcdev/client.js';
import { IrctcDevKeyPool } from './providers/irctcdev/keyPool.js';
import { IrctcDevProvider } from './providers/irctcdev/IrctcDevProvider.js';
import type { Capability } from './providers/RailProvider.js';
import { RailRadarClient } from './providers/railradar/client.js';
import { RailRadarProvider } from './providers/railradar/RailRadarProvider.js';
import { CircuitBreaker } from './providers/router/CircuitBreaker.js';
import { ProviderRouter, type RoutedProvider } from './providers/router/ProviderRouter.js';
import { SampleProvider } from './providers/sample/SampleProvider.js';
import { ApnsSender, DisabledPushSender, type PushSender } from './push/ApnsSender.js';
import { DisabledFcmSender, FcmSender, type FcmPushSender } from './push/FcmSender.js';
import { filePushRepository, type PushRepository } from './push/PushRepository.js';
import { PushService } from './push/PushService.js';
import { PushWatcher } from './push/PushWatcher.js';
import { StationBoardPoller } from './stats/StationBoardPoller.js';
import { MemoryCache } from './services/cache.js';
import { CacheSnapshot } from './services/CacheSnapshot.js';
import { RailService } from './services/RailService.js';
import { JsonFileStationStatsRepository, type StationStatsRepository } from './stats/StationStatsRepository.js';
import { StationStatsService } from './stats/StationStatsService.js';
import { JsonFileShareRepository, type ShareRepository } from './shares/ShareRepository.js';
import { ShareService } from './shares/ShareService.js';
import { WeatherService } from './weather/WeatherService.js';

/** Everything that can be swapped for a fake in tests. */
export interface ContainerOverrides {
  clock?: Clock;
  fetch?: typeof fetch;
  logger?: FastifyBaseLogger;
  /** RailRadar's budget store (the original, single one). */
  budgetStore?: BudgetStore;
  /** Budget stores of the other providers. */
  budgetStores?: Partial<Record<ProviderName, BudgetStore>>;
  shareRepository?: ShareRepository;
  accountRepository?: AccountRepository;
  appleVerifier?: AppleIdentityVerifier;
  appleRevoker?: AppleTokenRevoker;
  pushRepository?: PushRepository;
  /** Daily client counts; tests pass one without a file. */
  usage?: UsageTracker;
  pushSender?: PushSender;
  fcmSender?: FcmPushSender;
  /** WeatherKit; by default built from the config with `fetch`. */
  weather?: WeatherService;
  stationStatsRepository?: StationStatsRepository;
  /** Pause before the single upstream retry (RailRadar). */
  retryDelayMs?: number;
}

/** The providers to use, in order: keyed real providers from `PROVIDER_ORDER`, else the sample one. */
export function resolveProviderOrder(config: Config): ProviderName[] {
  const keyed: Record<ProviderName, boolean> = {
    irctcdev: config.irctcdev.apiKeys.length > 0,
    railradar: Boolean(config.railradarApiKey),
    sample: false,
  };
  if (!keyed.irctcdev && !keyed.railradar) {
    if (config.production) {
      throw new Error('No rail data provider key is set (IRCTCDEV_API_KEY or RAILRADAR_API_KEY); refusing to serve sample data in production.');
    }
    return ['sample'];
  }
  const order = config.providerOrder.filter((name) => keyed[name]);
  if (order.length === 0) {
    throw new Error('PROVIDER_ORDER names no provider whose API key is set.');
  }
  return order;
}

export function createContainer(config: Config, overrides: ContainerOverrides = {}): AppDeps {
  const clock = overrides.clock ?? systemClock;
  const logger = overrides.logger;

  const budgetFor = (options: { limit: number; perMinute: number; paceBurst: number | undefined; store: BudgetStore }) =>
    new RequestBudget({
      limit: options.limit,
      store: options.store,
      clock,
      perMinute: options.perMinute > 0 ? options.perMinute : undefined,
      paceBurst: options.paceBurst ?? Math.max(20, Math.ceil(options.limit * 0.03)),
    });

  const railradarBudget = budgetFor({
    limit: config.monthlyBudget,
    perMinute: config.upstreamPerMinute,
    // No rationing over the month unless RAILRADAR_PACE_BURST asks for it: the
    // limit mirrors the plan, and RailRadar's own remaining count (read from
    // every answer) keeps it honest.
    paceBurst: config.paceBurst ?? config.monthlyBudget,
    store: overrides.budgetStore ?? overrides.budgetStores?.railradar ?? new JsonFileBudgetStore(join(config.dataDir, 'budget.json')),
  });

  const circuit = () => new CircuitBreaker({ clock, failureThreshold: config.circuitFailures, cooldownMs: config.circuitCooldownMs });

  // To add a provider, implement RailProvider, give it a budget here and a name in PROVIDER_ORDER.
  const build: Record<ProviderName, () => RoutedProvider> = {
    irctcdev: () => {
      const keys = config.irctcdev.apiKeys.map((apiKey, index) => {
        // The first key keeps the file it always had.
        const file = index === 0 ? 'budget-irctcdev.json' : `budget-irctcdev-${index + 1}.json`;
        const budget = budgetFor({
          limit: config.irctcdev.monthlyBudget,
          perMinute: config.irctcdev.perMinute,
          paceBurst: config.irctcdev.paceBurst,
          store: (index === 0 ? overrides.budgetStores?.irctcdev : undefined) ?? new JsonFileBudgetStore(join(config.dataDir, file)),
        });
        const client = new IrctcDevClient({
          baseUrl: config.irctcdev.baseUrl,
          apiKey,
          fetch: overrides.fetch,
          timeoutMs: config.irctcdev.timeoutMs,
          beforeRequest: () => budget.consume(),
          clock,
          logger,
        });
        return { client, budget };
      });
      const pool = new IrctcDevKeyPool(keys, clock);
      return { provider: new IrctcDevProvider(pool, clock), budget: pool.budget, circuit: circuit() };
    },
    railradar: () => {
      const client = new RailRadarClient({
        baseUrl: config.railradarBaseUrl,
        apiKey: config.railradarApiKey as string,
        fetch: overrides.fetch,
        timeoutMs: config.upstreamTimeoutMs,
        retryDelayMs: overrides.retryDelayMs,
        beforeRequest: () => railradarBudget.consume(),
        onQuotaRemaining: (remaining) => railradarBudget.reconcile(remaining),
        logger,
      });
      return { provider: new RailRadarProvider(client), budget: railradarBudget, circuit: circuit() };
    },
    sample: () => ({ provider: new SampleProvider(clock), circuit: circuit() }),
  };

  const entries = resolveProviderOrder(config).map((name) => build[name]());
  const names = new Set(entries.map((entry) => entry.provider.name));
  const order: Partial<Record<Capability, ProviderName[]>> = {};
  for (const [capability, wanted] of Object.entries(config.providerOrderOverrides) as [Capability, ProviderName[]][]) {
    const usable = wanted.filter((name) => names.has(name));
    if (usable.length > 0) order[capability] = usable;
  }

  // The later provider's answers used to fill timetable gaps (stations without
  // a stop, platforms, coach order) barely change, so they are kept for 14 days
  // and shared by every user, instead of being asked for again every day.
  const enrichCache = new MemoryCache({ clock, maxEntries: 5000, staleRetentionMs: 30 * DAY_MS });
  const router = new ProviderRouter({
    providers: entries,
    order,
    enrich: config.enrich,
    enrichCache: { cache: enrichCache, clock, ttlMs: 14 * DAY_MS },
    logger,
  });
  // The sample provider has no quota; /health keeps reporting the RailRadar budget for it, as before.
  const primaryBudget = entries[0]?.budget ?? railradarBudget;

  // Fed only by trains and boards fetched anyway: no upstream request of its own.
  const stationStats = new StationStatsService({
    repository: overrides.stationStatsRepository ?? new JsonFileStationStatsRepository(join(config.dataDir, 'station-stats.json')),
    clock,
    logger,
  });

  const providerCache = new MemoryCache({ clock, maxEntries: config.cacheMaxEntries });
  // Saved to DATA_DIR so a restart or deploy doesn't empty it. Read now, written once started.
  const cacheSnapshot = new CacheSnapshot({
    path: join(config.dataDir, 'provider-cache.json'),
    caches: { provider: providerCache, enrich: enrichCache },
    clock,
    logger,
  });
  cacheSnapshot.load();

  const rail = new RailService({
    provider: router,
    cache: providerCache,
    clock,
    logger,
    liveRefresh: config.liveRefresh,
    pnrPrediction: config.pnrPrediction,
    observer: stationStats,
  });

  const shareRepository = overrides.shareRepository ?? new JsonFileShareRepository(join(config.dataDir, 'shares.json'));
  const shares = new ShareService({ repository: shareRepository, clock });
  const accountRepository = overrides.accountRepository ?? new FileAccountRepository(join(config.dataDir, 'accounts'));

  const accounts = new AccountService({
    repository: accountRepository,
    verifier: overrides.appleVerifier ?? new JwksAppleIdentityVerifier(config.apple.audiences),
    revoker:
      overrides.appleRevoker ??
      (config.apple.signInKey
        ? new AppleRestRevoker(
            {
              ...config.apple.signInKey,
              // Codes from the web flow (Android) are exchanged with the return URL they were issued for.
              redirectUris: config.apple.services ? { [config.apple.services.id]: config.apple.services.redirectUri } : {},
            },
            overrides.fetch,
            logger,
          )
        : undefined),
    shares,
    clock,
  });

  const sender =
    overrides.pushSender ??
    (config.push.apnsKey ? new ApnsSender({ key: config.push.apnsKey, clock, logger }) : new DisabledPushSender());
  const fcm =
    overrides.fcmSender ??
    (config.push.fcm ? new FcmSender({ account: config.push.fcm, clock, fetch: overrides.fetch, logger }) : new DisabledFcmSender());
  const pushRepository = overrides.pushRepository ?? filePushRepository(config.dataDir);
  const push = new PushService({
    repository: pushRepository,
    clock,
    sender,
    fcm,
    topic: config.push.topic,
  });
  const watcher = new PushWatcher({ rail, push, sender, fcm, clock, logger, topic: config.push.topic, maxRuns: config.push.maxRuns });
  const weather = overrides.weather ?? new WeatherService({ key: config.weather.key, clock, fetch: overrides.fetch, logger });
  const usage = overrides.usage ?? new UsageTracker({ path: join(config.dataDir, 'usage.json'), clock });
  const admin = config.admin
    ? {
        ...config.admin,
        stats: async () =>
          buildAdminStats({
            now: clock.now(),
            accounts: await accountRepository.list(),
            devices: pushRepository.devices.list(),
            liveActivities: pushRepository.liveActivities.size,
            startTokens: pushRepository.startTokens.size,
            liveUpdates: pushRepository.liveUpdates.size,
            shares: await shareRepository.list(),
            usage: usage.snapshot(),
            providers: router.status(),
            androidClientId: config.apple.services?.id,
          }),
      }
    : undefined;
  const stationPoller = new StationBoardPoller({ rail, logger, stations: config.stationPoll.stations, cycleMinutes: config.stationPoll.cycleMinutes });

  return {
    rail,
    shares,
    accounts,
    push,
    watcher,
    stationPoller,
    cacheSnapshot,
    stationStats,
    weather,
    providerName: router.name,
    budget: () => primaryBudget.snapshot(),
    providers: () => router.status(),
    clock,
    logger,
    rateLimitPerMinute: config.rateLimitPerMinute,
    pushRegistrationsPerMinute: config.push.registrationsPerMinute,
    trustProxy: config.trustProxy,
    usage,
    admin,
  };
}
