/**
 * Several irctc.dev keys used as one. Each key keeps its own client (the
 * upstream's rate windows are per key) and its own monthly budget. A request
 * goes to the usable key with the most budget left; when that key is refused
 * or out of its window, the next one is asked at once.
 */
import type { z } from 'zod';
import type { BudgetSnapshot, RequestBudget } from '../../budget/RequestBudget.js';
import { ProviderBlockedError, RateLimitedError } from '../../domain/errors.js';
import type { Clock } from '../../domain/time.js';
import type { IrctcDevBucket, IrctcDevClient, QueryValue } from './client.js';

/** What `IrctcDevProvider` needs: one client, or several behind a pool. */
export type IrctcDevGetter = Pick<IrctcDevClient, 'get'>;

export interface PooledKey {
  client: IrctcDevGetter;
  budget: RequestBudget;
}

export class IrctcDevKeyPool implements IrctcDevGetter {
  /** Epoch ms until which a key the upstream refused is left alone. */
  private readonly blockedUntil = new Map<PooledKey, number>();

  constructor(
    private readonly keys: readonly PooledKey[],
    private readonly clock: Clock,
  ) {
    if (keys.length === 0) throw new Error('IrctcDevKeyPool needs at least one key');
  }

  async get<T>(path: string, query: Record<string, QueryValue>, schema: z.ZodType<T>, bucket: IrctcDevBucket): Promise<T> {
    let refusal: unknown = new RateLimitedError();
    for (const key of this.usable()) {
      try {
        return await key.client.get(path, query, schema, bucket);
      } catch (error) {
        // Only what is about the key itself is worth asking another one.
        if (error instanceof ProviderBlockedError) this.blockedUntil.set(key, this.clock.now() + error.retryAfterMs);
        else if (!(error instanceof RateLimitedError)) throw error;
        refusal = error;
      }
    }
    throw refusal;
  }

  /** The keys together, as the router and `/health` see them. */
  readonly budget = {
    available: (): boolean => this.usable().length > 0,
    snapshot: (): BudgetSnapshot => {
      const all = this.keys.map((key) => key.budget.snapshot());
      return {
        used: all.reduce((sum, { used }) => sum + used, 0),
        limit: all.reduce((sum, { limit }) => sum + limit, 0),
        month: all[0]!.month,
      };
    },
  };

  private usable(): PooledKey[] {
    const now = this.clock.now();
    const left = ({ budget }: PooledKey): number => {
      const { used, limit } = budget.snapshot();
      return limit - used;
    };
    return this.keys
      .filter((key) => now >= (this.blockedUntil.get(key) ?? 0) && key.budget.available())
      .sort((a, b) => left(b) - left(a));
  }
}
