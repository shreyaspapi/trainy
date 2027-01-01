/**
 * A RailProvider over an ordered list of providers. For each call it walks the
 * list (or the capability's own order, when one is configured) and:
 *
 * - skips a provider that does not support the capability, whose budget is
 *   spent (monthly cap, pacing or per-minute), or whose circuit is open;
 * - on an upstream failure (error, timeout, unreadable answer) or a refusal
 *   (401/402/403/429, our budget) moves on to the next provider;
 * - stops at the first answer. "Not found" is an answer: it is not asked again
 *   elsewhere, so a mistyped train number costs one request, not one per provider;
 * - may enrich an answer that lacks optional fields from a later provider
 *   that has budget (see `enrich.ts`).
 *
 * It never adds providers of its own: whatever list it is given is all it
 * uses, so a production list without the sample provider can never answer
 * with sample data. `callSourced` reports which provider answered, for `meta.source`.
 */
import type { ProviderName } from '../../domain/contract.js';
import {
  AppError,
  BadRequestError,
  NotFoundError,
  ProviderBlockedError,
  RateLimitedError,
  UnsupportedCapabilityError,
  UpstreamUnavailableError,
} from '../../domain/errors.js';
import type {
  LiveSnapshot,
  LonLat,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TrainDisruption,
} from '../../domain/model.js';
import type { BoardHours, PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import { silentLogger, type Logger } from '../../logger.js';
import type { BudgetSnapshot, RequestBudget } from '../../budget/RequestBudget.js';
import type {
  Capability,
  CapabilityArgs,
  CapabilityResult,
  RailProvider,
  Sourced,
  SourcedRailProvider,
} from '../RailProvider.js';
import type { CircuitBreaker, CircuitState } from './CircuitBreaker.js';
import { ENRICHERS, type Enricher } from './enrich.js';
import type { Cache } from '../../services/cache.js';
import type { Clock } from '../../domain/time.js';

export interface RoutedProvider {
  provider: RailProvider;
  /** The provider's own request budget; omitted for one without a quota (sample). */
  budget?: Pick<RequestBudget, 'available' | 'snapshot'>;
  circuit: CircuitBreaker;
}

export interface ProviderRouterOptions {
  /** In order of preference. At least one. */
  providers: RoutedProvider[];
  /** Per-capability order (names from `providers`); capabilities not listed use the default order. */
  order?: { [K in Capability]?: ProviderName[] };
  /** Fill missing optional fields from a later provider (default true). */
  enrich?: boolean;
  /**
   * Keeps the later provider's answer used for enrichment (a timetable's
   * stations without a stop, platforms, coach order), which changes far less
   * often than the first provider's answer. Without it every enrichment asks
   * the later provider again.
   */
  enrichCache?: { cache: Cache; clock: Clock; ttlMs: number };
  logger?: Logger;
}

export interface ProviderStatus {
  name: ProviderName;
  budget: { used: number; limit: number } | null;
  circuit: CircuitState;
}

type Attempt<T> = { ok: true; value: T } | { ok: false; error: unknown };

export class ProviderRouter implements SourcedRailProvider {
  readonly name: ProviderName;
  readonly maxCacheTtlMs?: number;
  private readonly providers: RoutedProvider[];
  private readonly chains = new Map<Capability, RoutedProvider[]>();
  private readonly enrichEnabled: boolean;
  private readonly enrichCache: ProviderRouterOptions['enrichCache'];
  private readonly logger: Logger;

  constructor(options: ProviderRouterOptions) {
    if (options.providers.length === 0) throw new Error('ProviderRouter needs at least one provider');
    this.providers = options.providers;
    this.name = options.providers[0]!.provider.name;
    const caps = options.providers.map((entry) => entry.provider.maxCacheTtlMs).filter((ttl): ttl is number => ttl !== undefined);
    if (caps.length > 0) this.maxCacheTtlMs = Math.min(...caps);
    this.enrichEnabled = options.enrich ?? true;
    this.enrichCache = options.enrichCache;
    this.logger = options.logger ?? silentLogger;
    for (const [capability, names] of Object.entries(options.order ?? {}) as [Capability, ProviderName[]][]) {
      const chain = names.map((name) => this.providers.find((entry) => entry.provider.name === name)).filter((e) => e !== undefined);
      this.chains.set(capability, chain);
    }
  }

  /** Every provider, in default order, with its budget and circuit. For `/health`. */
  status(): ProviderStatus[] {
    return this.providers.map(({ provider, budget, circuit }) => {
      const snapshot: BudgetSnapshot | undefined = budget?.snapshot();
      return {
        name: provider.name,
        budget: snapshot ? { used: snapshot.used, limit: snapshot.limit } : null,
        circuit: circuit.state(),
      };
    });
  }

  supports(capability: Capability): boolean {
    return this.chain(capability).some((entry) => supports(entry.provider, capability));
  }

  async callSourced<K extends Capability>(capability: K, ...args: CapabilityArgs<K>): Promise<Sourced<CapabilityResult<K>>> {
    const chain = this.chain(capability);
    const errors: unknown[] = [];

    for (let index = 0; index < chain.length; index += 1) {
      const entry = chain[index]!;
      if (!this.usable(entry, capability, errors)) continue;
      const attempt = await this.attempt(entry, capability, args);
      if (attempt.ok) {
        const value = await this.enrich(capability, attempt.value, chain.slice(index + 1), args);
        return { value, source: entry.provider.name };
      }
      if (attempt.error instanceof NotFoundError) throw attempt.error;
      errors.push(attempt.error);
    }
    throw finalError(errors);
  }

  /** Default order, or the capability's own. */
  private chain(capability: Capability): RoutedProvider[] {
    return this.chains.get(capability) ?? this.providers;
  }

  /** Whether `entry` may be asked now; records why not. */
  private usable(entry: RoutedProvider, capability: Capability, errors: unknown[]): boolean {
    if (!supports(entry.provider, capability)) {
      errors.push(new UnsupportedCapabilityError());
      return false;
    }
    if (entry.budget && !entry.budget.available()) {
      errors.push(new RateLimitedError());
      return false;
    }
    if (!entry.circuit.tryAcquire()) {
      errors.push(new UpstreamUnavailableError());
      return false;
    }
    return true;
  }

  /** One call to one provider, with the circuit bookkeeping. */
  private async attempt<K extends Capability>(entry: RoutedProvider, capability: K, args: CapabilityArgs<K>): Promise<Attempt<CapabilityResult<K>>> {
    const { provider, circuit } = entry;
    try {
      const method = provider[capability] as (...input: CapabilityArgs<K>) => Promise<CapabilityResult<K>>;
      const value = await method.apply(provider, args);
      circuit.success();
      return { ok: true, value };
    } catch (error) {
      if (error instanceof NotFoundError) {
        circuit.success();
      } else if (error instanceof ProviderBlockedError) {
        circuit.trip(error.retryAfterMs);
        this.logger.warn({ provider: provider.name, capability, retryAfterMs: error.retryAfterMs }, 'provider refused our key or credits');
      } else if (error instanceof UnsupportedCapabilityError || error instanceof RateLimitedError || error instanceof BadRequestError) {
        // Says nothing about the provider's health.
        circuit.release();
        this.logger.debug({ provider: provider.name, capability, code: (error as AppError).code }, 'provider skipped');
      } else {
        circuit.failure();
        const code = error instanceof AppError ? error.code : 'bug';
        if (!(error instanceof AppError)) {
          this.logger.error({ provider: provider.name, capability, error: error instanceof Error ? error.name : 'unknown' }, 'provider threw');
        }
        this.logger.warn({ provider: provider.name, capability, code, circuit: circuit.state() }, 'provider failed, trying the next');
      }
      return { ok: false, error };
    }
  }

  /** `value` with gaps filled by the first later provider that can and may be asked. */
  private async enrich<K extends Capability>(
    capability: K,
    value: CapabilityResult<K>,
    later: RoutedProvider[],
    args: CapabilityArgs<K>,
  ): Promise<CapabilityResult<K>> {
    const enricher = ENRICHERS[capability] as Enricher<K> | undefined;
    if (!this.enrichEnabled || !enricher || !enricher.needs(value)) return value;
    const store = this.enrichCache;
    const key = `enrich:${capability}:${JSON.stringify(args)}`;
    const kept = store?.cache.get<CapabilityResult<K>>(key);
    // A kept answer still fresh: no provider is asked.
    if (store && kept && store.clock.now() < kept.expiresAt) return enricher.merge(value, kept.value);
    for (const entry of later) {
      if (!this.usable(entry, capability, [])) continue;
      const attempt = await this.attempt(entry, capability, args);
      if (attempt.ok) {
        store?.cache.set(key, attempt.value, store.ttlMs);
        return enricher.merge(value, attempt.value);
      }
    }
    // No later provider could answer: an older kept answer beats none.
    return kept ? enricher.merge(value, kept.value) : value;
  }

  // ---- RailProvider: each capability through the chain.

  async searchTrains(query: string): Promise<TrainSummary[]> {
    return (await this.callSourced('searchTrains', query)).value;
  }

  async searchStations(query: string): Promise<StationRef[]> {
    return (await this.callSourced('searchStations', query)).value;
  }

  async getTimetable(trainNumber: string): Promise<Timetable> {
    return (await this.callSourced('getTimetable', trainNumber)).value;
  }

  async getRouteGeometry(trainNumber: string): Promise<LonLat[]> {
    return (await this.callSourced('getRouteGeometry', trainNumber)).value;
  }

  async getLiveStatus(trainNumber: string, date?: string): Promise<LiveSnapshot | null> {
    return (await this.callSourced('getLiveStatus', trainNumber, date)).value;
  }

  async getFormation(trainNumber: string): Promise<string[]> {
    return (await this.callSourced('getFormation', trainNumber)).value;
  }

  async getPnrStatus(pnr: string): Promise<PnrStatus> {
    return (await this.callSourced('getPnrStatus', pnr)).value;
  }

  async getPnrPrediction(pnr: string): Promise<number | null> {
    return (await this.callSourced('getPnrPrediction', pnr)).value;
  }

  async getStationBoard(stationCode: string, hours: BoardHours): Promise<StationBoardData> {
    return (await this.callSourced('getStationBoard', stationCode, hours)).value;
  }

  async getTrainsBetween(from: string, to: string, date: string): Promise<TrainBetween[]> {
    return (await this.callSourced('getTrainsBetween', from, to, date)).value;
  }

  async getPunctuality(trainNumber: string): Promise<PunctualityStats> {
    return (await this.callSourced('getPunctuality', trainNumber)).value;
  }

  async getDisruptions(): Promise<TrainDisruption[]> {
    return (await this.callSourced('getDisruptions')).value;
  }
}

const supports = (provider: RailProvider, capability: Capability): boolean => provider.supports?.(capability) ?? true;

/**
 * The error for a call no provider answered, from what each said: a failure
 * beats a budget refusal, which beats a rejected request, which beats "unsupported".
 */
function finalError(errors: unknown[]): AppError {
  const failed = errors.find(
    (error) =>
      !(error instanceof AppError) ||
      (error.code === 'upstream_unavailable' && !(error instanceof UnsupportedCapabilityError)),
  );
  if (failed) return new UpstreamUnavailableError();
  const limited = errors.find((error) => error instanceof RateLimitedError);
  if (limited) return limited as RateLimitedError;
  const rejected = errors.find((error) => error instanceof BadRequestError);
  if (rejected) return rejected as BadRequestError;
  return new UnsupportedCapabilityError();
}
