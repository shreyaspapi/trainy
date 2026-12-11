/**
 * Keeps the long-lived part of the provider cache across restarts and
 * deploys, so every deploy doesn't send each train's first request back to
 * the providers.
 *
 * Only answers that are the same for everyone and slow to change are saved:
 * timetables, routes, coach orders, searches, trains between stations,
 * punctuality, disruptions and the enrichment answers. PNRs (personal),
 * live readings and station boards (minutes old) stay in memory only.
 *
 * The snapshot is written every `everyMs` while running and when the server
 * stops, to a temporary file renamed over the old one, so a crash mid-write
 * never leaves a half file. Nothing is written until `start()`.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import type { CacheEntry, MemoryCache } from './cache.js';

/** Key prefixes that may be written to disk. Anything else (`pnr:`, `live:`, `board:`) never is. */
export const PERSISTED_PREFIXES: readonly string[] = [
  'timetable:',
  'route:',
  'formation:',
  'search:',
  'between:',
  'punctuality:',
  'disruptions',
  'enrich:',
];

export const isPersisted = (key: string): boolean => PERSISTED_PREFIXES.some((prefix) => key.startsWith(prefix));

interface SnapshotFile {
  version: 1;
  savedAt: number;
  caches: Record<string, Array<[string, CacheEntry]>>;
}

export interface CacheSnapshotOptions {
  path: string;
  /** Named caches, so each comes back to the right place. */
  caches: Record<string, MemoryCache>;
  clock: Clock;
  logger?: Logger;
  /** How often a snapshot is written while running. */
  everyMs?: number;
}

export class CacheSnapshot {
  private readonly path: string;
  private readonly caches: Record<string, MemoryCache>;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly everyMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  constructor(options: CacheSnapshotOptions) {
    this.path = options.path;
    this.caches = options.caches;
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.everyMs = options.everyMs ?? 10 * 60 * 1000;
  }

  /** Reads the last snapshot into the caches. A missing or damaged file is skipped. Returns entries added. */
  load(): number {
    let file: SnapshotFile;
    try {
      file = JSON.parse(readFileSync(this.path, 'utf8')) as SnapshotFile;
    } catch {
      return 0;
    }
    if (file?.version !== 1 || typeof file.caches !== 'object' || file.caches === null) return 0;
    let added = 0;
    for (const [name, cache] of Object.entries(this.caches)) {
      const saved = file.caches[name];
      if (!Array.isArray(saved)) continue;
      // Only keys that may be saved come back, whatever the file says.
      added += cache.restore(saved.filter((item) => Array.isArray(item) && typeof item[0] === 'string' && isPersisted(item[0])));
    }
    if (added > 0) this.logger.info({ entries: added }, 'provider cache restored');
    return added;
  }

  /** Starts writing snapshots; also allows the final write on `stop()`. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.timer = setInterval(() => this.save(), this.everyMs);
    this.timer.unref?.();
  }

  /** Writes a last snapshot (when started) and stops. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.started) this.save();
    this.started = false;
  }

  /** Writes a snapshot now. Never throws. */
  save(): void {
    const file: SnapshotFile = { version: 1, savedAt: this.clock.now(), caches: {} };
    for (const [name, cache] of Object.entries(this.caches)) file.caches[name] = cache.entriesFor(isPersisted);
    const temporary = `${this.path}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(temporary, JSON.stringify(file));
      renameSync(temporary, this.path);
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'provider cache could not be saved');
    }
  }
}
