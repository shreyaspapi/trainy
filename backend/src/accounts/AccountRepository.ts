/**
 * Storage port for accounts, with an in-memory implementation (tests) and a
 * file-per-account one (production), loaded once at start-up. One file each
 * keeps a save small however many people sign up, and needs no database.
 */
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { SyncDataSchema } from '../domain/contract.js';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';

const hash = z.string().regex(/^[0-9a-f]{64}$/);

export const StoredAccountSchema = z.strictObject({
  id: z.uuid(),
  /** Apple's `sub`: stable per user and team. */
  appleSub: z.string().min(1).max(255),
  createdAt: z.string(),
  /** SHA-256 of each session token; the tokens themselves are never stored. */
  sessions: z.array(z.strictObject({ hash, createdAt: z.string(), lastUsedAt: z.string() })),
  /** For revoking Apple's grant when the account is deleted; `null` when not configured. */
  appleRefreshToken: z.string().nullable(),
  /** Client the refresh token was issued to (bundle ID, or the Services ID for Android), needed for the revoke call. */
  clientId: z.string(),
  data: SyncDataSchema.nullable(),
  dataUpdatedAt: z.string().nullable(),
  /** Where to answer a support request: typed in the app, or else shared through Sign in with Apple. Missing in older records. */
  email: z.string().max(254).nullable().default(null),
  /** Whether `email` was typed in the app (which Apple's never replaces) or came from Apple. */
  emailSource: z.enum(['app', 'apple']).nullable().default(null),
});
export type StoredAccount = z.infer<typeof StoredAccountSchema>;

export interface AccountRepository {
  get(id: string): Promise<StoredAccount | null>;
  findByAppleSub(sub: string): Promise<StoredAccount | null>;
  findBySessionHash(sessionHash: string): Promise<StoredAccount | null>;
  /** Stores an account, replacing any with the same id. */
  save(account: StoredAccount): Promise<void>;
  delete(id: string): Promise<void>;
  /** Every account, for the admin counts. */
  list(): Promise<StoredAccount[]>;
}

const copy = (account: StoredAccount): StoredAccount => structuredClone(account);

export class MemoryAccountRepository implements AccountRepository {
  protected readonly accounts = new Map<string, StoredAccount>();

  async get(id: string): Promise<StoredAccount | null> {
    const account = this.accounts.get(id);
    return account ? copy(account) : null;
  }

  async findByAppleSub(sub: string): Promise<StoredAccount | null> {
    for (const account of this.accounts.values()) if (account.appleSub === sub) return copy(account);
    return null;
  }

  async findBySessionHash(sessionHash: string): Promise<StoredAccount | null> {
    for (const account of this.accounts.values()) {
      if (account.sessions.some((session) => session.hash === sessionHash)) return copy(account);
    }
    return null;
  }

  async save(account: StoredAccount): Promise<void> {
    this.accounts.set(account.id, copy(account));
    this.persist(account);
  }

  async delete(id: string): Promise<void> {
    if (this.accounts.delete(id)) this.remove(id);
  }

  async list(): Promise<StoredAccount[]> {
    return [...this.accounts.values()].map(copy);
  }

  /** Hooks for subclasses that write the records somewhere durable. */
  protected persist(_account: StoredAccount): void {}
  protected remove(_id: string): void {}
}

/** `DATA_DIR/accounts/<id>.json`, one file per account. */
export class FileAccountRepository extends MemoryAccountRepository {
  constructor(private readonly directory: string) {
    super();
    let names: string[] = [];
    try {
      names = readdirSync(directory).filter((name) => name.endsWith('.json'));
    } catch {
      // No accounts yet.
    }
    for (const name of names) {
      const parsed = StoredAccountSchema.safeParse(readJsonFile(join(directory, name)));
      if (parsed.success && `${parsed.data.id}.json` === name) this.accounts.set(parsed.data.id, parsed.data);
    }
  }

  protected override persist(account: StoredAccount): void {
    writeJsonFile(join(this.directory, `${account.id}.json`), account);
  }

  protected override remove(id: string): void {
    rmSync(join(this.directory, `${id}.json`), { force: true });
  }
}
