/**
 * Read-through caching for provider calls, built to protect a tiny upstream quota:
 *
 * - a fresh entry is served without calling the provider;
 * - concurrent requests for the same key share one provider call;
 * - "not found" answers are remembered, so a mistyped train number costs one request, not one per retry;
 * - after an upstream failure the provider is left alone for a short while;
 * - when the provider fails or the budget is spent, an expired entry is served and marked stale.
 */
import { AppError, NotFoundError } from '../domain/errors.js';
import { MINUTE_MS, type Clock } from '../domain/time.js';
import type { Cache } from './cache.js';

export interface Fetched<T> {
  value: T;
  /** When the value came from the provider, epoch ms. */
  fetchedAt: number;
  /** True when no provider call was made for this answer. */
  cached: boolean;
  /** True when the value is past its TTL and served only because the provider could not be asked. */
  stale: boolean;
}

export interface CachedFetcherOptions {
  cache: Cache;
  clock: Clock;
  /** Upper bound applied to every TTL (see `RailProvider.maxCacheTtlMs`). */
  maxTtlMs?: number;
  /** How long a "not found" answer is remembered, at most. */
  notFoundTtlMs?: number;
  /** How long the provider is left alone after it failed for a key. */
  failureBackoffMs?: number;
}

/** Cached marker for "the provider said this does not exist". */
interface Tombstone {
  notFound: true;
  message: string;
}

type Stored<T> = { found: T } | Tombstone;

const isTombstone = (stored: Stored<unknown>): stored is Tombstone => 'notFound' in stored;

/** Failures worth papering over with stale data: the thing may well exist, we just cannot ask. */
const isTransient = (error: unknown): error is AppError =>
  error instanceof AppError && (error.code === 'upstream_unavailable' || error.code === 'rate_limited');

export class CachedFetcher {
  private readonly cache: Cache;
  private readonly clock: Clock;
  private readonly maxTtlMs: number;
  private readonly notFoundTtlMs: number;
  private readonly failureBackoffMs: number;
  private readonly inFlight = new Map<string, Promise<Fetched<unknown>>>();
  private readonly recentFailures = new Map<string, { until: number; error: AppError }>();

  constructor(options: CachedFetcherOptions) {
    this.cache = options.cache;
    this.clock = options.clock;
    this.maxTtlMs = options.maxTtlMs ?? Number.POSITIVE_INFINITY;
    this.notFoundTtlMs = options.notFoundTtlMs ?? 60 * MINUTE_MS;
    this.failureBackoffMs = options.failureBackoffMs ?? MINUTE_MS;
  }

  /**
   * The cached value for `key`, or the result of `load` (which is then cached
   * for `ttl`). `ttl` may depend on the value, e.g. a final PNR status can be
   * kept longer than a waitlisted one. Rejects with the loader's error when
   * there is nothing to fall back on.
   */
  fetch<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<Fetched<T>> {
    const pending = this.inFlight.get(key);
    if (pending) return pending as Promise<Fetched<T>>;
    const promise = this.resolve(key, ttl, load).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  /** The cached value for `key`, fresh or expired, without asking the provider; `null` when there is none. */
  peek<T>(key: string): Fetched<T> | null {
    const entry = this.cache.get<Stored<T>>(key);
    if (!entry || isTombstone(entry.value)) return null;
    return { value: entry.value.found, fetchedAt: entry.storedAt, cached: true, stale: this.clock.now() >= entry.expiresAt };
  }

  private async resolve<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<Fetched<T>> {
    const ttlFor = (value: T): number => Math.min(typeof ttl === 'function' ? ttl(value) : ttl, this.maxTtlMs);
    const notFoundTtl = Math.min(typeof ttl === 'number' ? ttl : this.notFoundTtlMs, this.notFoundTtlMs, this.maxTtlMs);
    const now = this.clock.now();
    const entry = this.cache.get<Stored<T>>(key);

    if (entry && now < entry.expiresAt) {
      if (isTombstone(entry.value)) throw new NotFoundError(entry.value.message);
      return { value: entry.value.found, fetchedAt: entry.storedAt, cached: true, stale: false };
    }

    const staleValue = entry && !isTombstone(entry.value) ? { value: entry.value.found, fetchedAt: entry.storedAt } : null;
    const fallBack = (error: AppError): Fetched<T> => {
      if (staleValue) return { ...staleValue, cached: true, stale: true };
      throw error;
    };

    const failure = this.recentFailures.get(key);
    if (failure) {
      if (now < failure.until) return fallBack(failure.error);
      this.recentFailures.delete(key);
    }

    try {
      const value = await load();
      this.cache.set<Stored<T>>(key, { found: value }, ttlFor(value));
      return { value, fetchedAt: now, cached: false, stale: false };
    } catch (error) {
      if (error instanceof NotFoundError) {
        this.cache.set<Stored<T>>(key, { notFound: true, message: error.message }, notFoundTtl);
        throw error;
      }
      if (isTransient(error)) {
        this.recentFailures.set(key, { until: now + this.failureBackoffMs, error });
        this.pruneFailures(now);
        return fallBack(error);
      }
      throw error;
    }
  }

  private pruneFailures(now: number): void {
    if (this.recentFailures.size < 500) return;
    for (const [key, failure] of this.recentFailures) {
      if (now >= failure.until) this.recentFailures.delete(key);
    }
  }
}
