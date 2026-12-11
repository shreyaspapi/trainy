/**
 * Cache port and its in-memory TTL implementation.
 *
 * `get` returns expired entries too: when the upstream is down or the budget
 * is spent, an old answer marked stale is better than no answer.
 */
import type { Clock } from '../domain/time.js';

export interface CacheEntry<T = unknown> {
  value: T;
  /** When the value was fetched from the provider, epoch ms. */
  storedAt: number;
  /** The entry is fresh while `now < expiresAt`. */
  expiresAt: number;
}

export interface Cache {
  /** The entry for `key`, fresh or expired, or `undefined`. */
  get<T>(key: string): CacheEntry<T> | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  delete(key: string): void;
}

export interface MemoryCacheOptions {
  clock: Clock;
  /** Oldest entries are dropped beyond this many. */
  maxEntries?: number;
  /** How long past expiry an entry is kept for stale fallback. */
  staleRetentionMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class MemoryCache implements Cache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly clock: Clock;
  private readonly maxEntries: number;
  private readonly staleRetentionMs: number;

  constructor(options: MemoryCacheOptions) {
    this.clock = options.clock;
    this.maxEntries = options.maxEntries ?? 2000;
    this.staleRetentionMs = options.staleRetentionMs ?? 7 * DAY_MS;
  }

  get<T>(key: string): CacheEntry<T> | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.clock.now() >= entry.expiresAt + this.staleRetentionMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry as CacheEntry<T>;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const now = this.clock.now();
    // Re-inserting moves the key to the end, so the Map stays ordered oldest-first.
    this.entries.delete(key);
    this.entries.set(key, { value, storedAt: now, expiresAt: now + ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }

  /** The entries whose key passes `keep` and that are still within stale retention, oldest first. */
  entriesFor(keep: (key: string) => boolean): Array<[string, CacheEntry]> {
    const now = this.clock.now();
    const out: Array<[string, CacheEntry]> = [];
    for (const [key, entry] of this.entries) {
      if (keep(key) && now < entry.expiresAt + this.staleRetentionMs) out.push([key, entry]);
    }
    return out;
  }

  /**
   * Puts saved entries back, oldest first, as they were (fresh ones stay
   * fresh until their own expiry). Entries past stale retention and keys
   * already held are skipped. Returns how many were added.
   */
  restore(saved: Iterable<[string, CacheEntry]>): number {
    const now = this.clock.now();
    let added = 0;
    for (const [key, entry] of saved) {
      if (this.entries.has(key)) continue;
      if (typeof entry?.storedAt !== 'number' || typeof entry.expiresAt !== 'number') continue;
      if (now >= entry.expiresAt + this.staleRetentionMs) continue;
      this.entries.set(key, { value: entry.value, storedAt: entry.storedAt, expiresAt: entry.expiresAt });
      added += 1;
    }
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    return added;
  }
}
