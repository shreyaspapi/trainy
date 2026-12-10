/**
 * Storage port for shared trips, with an in-memory implementation (tests) and
 * a JSON-file one (production: a handful of small records, no database needed).
 */
import { ShareSchema, type Share } from '../domain/contract.js';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';

export interface ShareRepository {
  get(code: string): Promise<Share | null>;
  /** Stores a new record. The caller guarantees the code is unused. */
  insert(share: Share): Promise<void>;
  /** Removes a record; resolves `false` when there was none. */
  delete(code: string): Promise<boolean>;
  list(): Promise<Share[]>;
}

export class MemoryShareRepository implements ShareRepository {
  protected readonly shares = new Map<string, Share>();

  async get(code: string): Promise<Share | null> {
    const share = this.shares.get(code);
    return share ? { ...share } : null;
  }

  async insert(share: Share): Promise<void> {
    this.shares.set(share.code, { ...share });
    this.persist();
  }

  async delete(code: string): Promise<boolean> {
    const existed = this.shares.delete(code);
    if (existed) this.persist();
    return existed;
  }

  async list(): Promise<Share[]> {
    return [...this.shares.values()].map((share) => ({ ...share }));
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
        // Anything that no longer matches the contract (hand-edited, older format) is dropped.
        const share = ShareSchema.safeParse(candidate);
        if (share.success) this.shares.set(share.data.code, share.data);
      }
    }
  }

  protected override persist(): void {
    writeJsonFile(this.filePath, [...this.shares.values()]);
  }
}
