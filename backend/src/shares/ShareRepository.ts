/**
 * Storage port for shares, with an in-memory implementation (tests) and a
 * JSON-file one (production: a handful of small records, no database needed).
 */
import { StoredShareSchema, type StoredShare } from '../domain/contract.js';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';

export interface ShareRepository {
  get(code: string): Promise<StoredShare | null>;
  /** Stores a record, replacing any with the same code. */
  save(share: StoredShare): Promise<void>;
  /** Removes a record; resolves `false` when there was none. */
  delete(code: string): Promise<boolean>;
  list(): Promise<StoredShare[]>;
}

const copy = (share: StoredShare): StoredShare => ({
  ...share,
  trips: share.trips.map((trip) => ({ ...trip })),
  ...(share.followers ? { followers: [...share.followers] } : {}),
  ...(share.passport ? { passport: structuredClone(share.passport) } : {}),
  ...(share.hidden ? { hidden: [...share.hidden] } : {}),
});

export class MemoryShareRepository implements ShareRepository {
  protected readonly shares = new Map<string, StoredShare>();

  async get(code: string): Promise<StoredShare | null> {
    const share = this.shares.get(code);
    return share ? copy(share) : null;
  }

  async save(share: StoredShare): Promise<void> {
    this.shares.set(share.code, copy(share));
    this.persist();
  }

  async delete(code: string): Promise<boolean> {
    const existed = this.shares.delete(code);
    if (existed) this.persist();
    return existed;
  }

  async list(): Promise<StoredShare[]> {
    return [...this.shares.values()].map(copy);
  }

  /** Hook for subclasses that write the records somewhere durable. */
  protected persist(): void {}
}

/** Keeps every record in one JSON file (e.g. `data/shares.json`), loaded once at start-up. */
export class JsonFileShareRepository extends MemoryShareRepository {
  constructor(private readonly filePath: string) {
    super();
    const saved = readJsonFile(filePath);
    if (Array.isArray(saved)) {
      for (const candidate of saved) {
        // Anything that no longer matches the contract (hand-edited, the older
        // one-train format) is dropped.
        const share = StoredShareSchema.safeParse(candidate);
        if (share.success) this.shares.set(share.data.code, share.data);
      }
    }
  }

  protected override persist(): void {
    writeJsonFile(this.filePath, [...this.shares.values()]);
  }
}
