import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RequestBudget } from '../../../src/budget/RequestBudget.js';
import { MemoryBudgetStore } from '../../../src/budget/stores.js';
import { NotFoundError, ProviderBlockedError, RateLimitedError } from '../../../src/domain/errors.js';
import { IrctcDevKeyPool } from '../../../src/providers/irctcdev/keyPool.js';
import { MINUTE, TestClock } from '../../helpers.js';

function setup(limits: number[]) {
  const clock = new TestClock('2026-12-31T11:00:00+05:30');
  const keys = limits.map((limit, index) => {
    const budget = new RequestBudget({ limit, store: new MemoryBudgetStore(), clock });
    const get = vi.fn(async (): Promise<any> => {
      budget.consume();
      return `key ${index + 1}`;
    });
    return { client: { get }, budget };
  });
  const pool = new IrctcDevKeyPool(keys, clock);
  return { clock, keys, pool, ask: () => pool.get('/x', {}, z.string(), 'live') };
}

describe('IrctcDevKeyPool', () => {
  it('spends the keys evenly, up to the sum of their budgets', async () => {
    const { pool, keys, ask } = setup([3, 3]);
    for (let i = 0; i < 6; i += 1) await ask();
    expect(keys.map((key) => key.budget.snapshot().used)).toEqual([3, 3]);
    expect(pool.budget.snapshot()).toEqual({ used: 6, limit: 6, month: '2026-12' });
    expect(pool.budget.available()).toBe(false);
    await expect(ask()).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('uses the second key when the first one is spent', async () => {
    const { pool, ask } = setup([0, 5]);
    expect(pool.budget.available()).toBe(true);
    expect(await ask()).toBe('key 2');
  });

  it('asks the other key when one is out of its window or refused, and leaves a refused one alone for a while', async () => {
    const { clock, keys, ask } = setup([10, 5]);
    keys[0]!.client.get.mockRejectedValueOnce(new RateLimitedError());
    expect(await ask()).toBe('key 2');
    expect(await ask()).toBe('key 1');
    keys[0]!.client.get.mockRejectedValueOnce(new ProviderBlockedError(15 * MINUTE));
    expect(await ask()).toBe('key 2');
    expect(await ask()).toBe('key 2');
    clock.advance(15 * MINUTE);
    expect(await ask()).toBe('key 1');
  });

  it('does not spend a second request on an answer about the question itself', async () => {
    const { keys, ask } = setup([10, 5]);
    keys[0]!.client.get.mockRejectedValueOnce(new NotFoundError('No such train.'));
    await expect(ask()).rejects.toBeInstanceOf(NotFoundError);
    expect(keys[1]!.client.get).not.toHaveBeenCalled();
  });
});
