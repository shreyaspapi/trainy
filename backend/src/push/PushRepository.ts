/**
 * Storage for push registrations, keyed by push token (APNs, or FCM on Android): an in-memory
 * implementation (tests) and a file-per-record one (production), loaded once
 * at start-up, like the accounts. One small file each keeps the frequent
 * "last notified" writes small however many devices register.
 *
 * Files are named by the SHA-256 of the token, so tokens never appear in
 * file names or directory listings.
 */
import { createHash } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';
import {
  StoredDeviceSchema,
  StoredLiveActivitySchema,
  StoredLiveUpdatesSchema,
  StoredStartTokenSchema,
  type StoredDevice,
  type StoredLiveActivity,
  type StoredLiveUpdates,
  type StoredStartToken,
} from './model.js';

export interface TokenStore<T extends { token: string }> {
  get(token: string): T | null;
  /** Stores a record, replacing any with the same token. */
  put(record: T): void;
  /** Removes a record; `false` when there was none. */
  delete(token: string): boolean;
  list(): T[];
  readonly size: number;
}

export class MemoryTokenStore<T extends { token: string }> implements TokenStore<T> {
  protected readonly records = new Map<string, T>();

  get(token: string): T | null {
    const record = this.records.get(token);
    return record ? structuredClone(record) : null;
  }

  put(record: T): void {
    this.records.set(record.token, structuredClone(record));
    this.persist(record);
  }

  delete(token: string): boolean {
    const existed = this.records.delete(token);
    if (existed) this.remove(token);
    return existed;
  }

  list(): T[] {
    return [...this.records.values()].map((record) => structuredClone(record));
  }

  get size(): number {
    return this.records.size;
  }

  /** Hooks for subclasses that write the records somewhere durable. */
  protected persist(_record: T): void {}
  protected remove(_token: string): void {}
}

const fileNameOf = (token: string): string => `${createHash('sha256').update(token).digest('hex')}.json`;

/** `<directory>/<sha256 of token>.json`, one file per record. Records that no longer parse are skipped. */
export class FileTokenStore<T extends { token: string }> extends MemoryTokenStore<T> {
  constructor(
    private readonly directory: string,
    schema: z.ZodType<T>,
  ) {
    super();
    let names: string[] = [];
    try {
      names = readdirSync(directory).filter((name) => name.endsWith('.json'));
    } catch {
      // Nothing stored yet.
    }
    for (const name of names) {
      const parsed = schema.safeParse(readJsonFile(join(directory, name)));
      if (parsed.success && fileNameOf(parsed.data.token) === name) this.records.set(parsed.data.token, parsed.data);
    }
  }

  protected override persist(record: T): void {
    writeJsonFile(join(this.directory, fileNameOf(record.token)), record);
  }

  protected override remove(token: string): void {
    rmSync(join(this.directory, fileNameOf(token)), { force: true });
  }
}

export interface PushRepository {
  devices: TokenStore<StoredDevice>;
  liveActivities: TokenStore<StoredLiveActivity>;
  /** Push-to-start tokens, with the trips whose Live Activity the server starts. */
  startTokens: TokenStore<StoredStartToken>;
  /** Android Live Updates, keyed by the device's FCM token. */
  liveUpdates: TokenStore<StoredLiveUpdates>;
}

export const memoryPushRepository = (): PushRepository => ({
  devices: new MemoryTokenStore<StoredDevice>(),
  liveActivities: new MemoryTokenStore<StoredLiveActivity>(),
  startTokens: new MemoryTokenStore<StoredStartToken>(),
  liveUpdates: new MemoryTokenStore<StoredLiveUpdates>(),
});

/** `DATA_DIR/devices/`, `DATA_DIR/live-activities/`, `DATA_DIR/live-activity-starts/` and `DATA_DIR/live-updates/`. */
export const filePushRepository = (dataDir: string): PushRepository => ({
  devices: new FileTokenStore(join(dataDir, 'devices'), StoredDeviceSchema),
  liveActivities: new FileTokenStore(join(dataDir, 'live-activities'), StoredLiveActivitySchema),
  startTokens: new FileTokenStore(join(dataDir, 'live-activity-starts'), StoredStartTokenSchema),
  liveUpdates: new FileTokenStore(join(dataDir, 'live-updates'), StoredLiveUpdatesSchema),
});
