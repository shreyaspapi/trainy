import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RequestBudget, type BudgetStore } from '../../src/budget/RequestBudget.js';
import { JsonFileBudgetStore, MemoryBudgetStore } from '../../src/budget/stores.js';
import { RateLimitedError } from '../../src/domain/errors.js';
import { DAY, MINUTE, SECOND, TestClock } from '../helpers.js';

const budgetWith = (limit: number, clock: TestClock, store: BudgetStore = new MemoryBudgetStore()) =>
  new RequestBudget({ limit, store, clock });

describe('RequestBudget', () => {
  it('counts requests', () => {
    const budget = budgetWith(100, new TestClock('2026-12-10T12:00:00+05:30'));
    expect(budget.snapshot()).toEqual({ used: 0, limit: 100, month: '2026-12' });
    budget.consume();
    budget.consume();
    expect(budget.snapshot()).toEqual({ used: 2, limit: 100, month: '2026-12' });
  });

  it('refuses with rate_limited once the cap is reached, without counting further', () => {
    const budget = budgetWith(2, new TestClock('2026-12-10T12:00:00+05:30'));
    budget.consume();
    budget.consume();
    expect(() => budget.consume()).toThrow(RateLimitedError);
    try {
      budget.consume();
    } catch (error) {
      expect((error as RateLimitedError).code).toBe('rate_limited');
      expect((error as RateLimitedError).httpStatus).toBe(429);
    }
    expect(budget.snapshot().used).toBe(2);
  });

  it('allows nothing when the limit is zero', () => {
    const budget = budgetWith(0, new TestClock('2026-12-10T12:00:00+05:30'));
    expect(() => budget.consume()).toThrow(RateLimitedError);
  });

  it('starts again when the calendar month changes in IST', () => {
    // 23:59 IST on 31 December is still December in IST (and in UTC).
    const clock = new TestClock('2026-12-31T23:59:00+05:30');
    const budget = budgetWith(1, clock);
    budget.consume();
    expect(() => budget.consume()).toThrow(RateLimitedError);

    clock.advance(MINUTE); // 00:00 IST on 1 January, which is still 31 December in UTC
    expect(budget.snapshot()).toEqual({ used: 0, limit: 1, month: '2027-01' });
    expect(() => budget.consume()).not.toThrow();
    expect(budget.snapshot().used).toBe(1);
  });

  it('does not reset at UTC midnight inside an IST month', () => {
    const clock = new TestClock('2026-12-15T05:29:00+05:30'); // 23:59 UTC the day before
    const budget = budgetWith(5, clock);
    budget.consume();
    clock.advance(2 * MINUTE);
    expect(budget.snapshot().used).toBe(1);
  });

  describe('reconcile with the upstream count', () => {
    it('raises used when the upstream has less left than we think', () => {
      const budget = budgetWith(100, new TestClock('2026-12-10T12:00:00+05:30'));
      budget.consume();
      budget.reconcile(60);
      expect(budget.snapshot().used).toBe(40);
    });

    it('never lowers used and never exceeds the limit', () => {
      const budget = budgetWith(100, new TestClock('2026-12-10T12:00:00+05:30'));
      for (let i = 0; i < 10; i += 1) budget.consume();
      budget.reconcile(99);
      expect(budget.snapshot().used).toBe(10);
      // A bigger upstream plan than our own cap tells us nothing.
      budget.reconcile(29_000);
      expect(budget.snapshot().used).toBe(10);
      budget.reconcile(0);
      expect(budget.snapshot().used).toBe(100);
      expect(() => budget.consume()).toThrow(RateLimitedError);
    });
  });

  describe('persistence', () => {
    let dir: string;
    let file: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'trainy-budget-'));
      file = join(dir, 'nested', 'budget.json');
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('survives a restart', () => {
      const clock = new TestClock('2026-12-10T12:00:00+05:30');
      const before = budgetWith(100, clock, new JsonFileBudgetStore(file));
      before.consume();
      before.consume();
      before.consume();
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ month: '2026-12', used: 3 });

      const after = budgetWith(100, clock, new JsonFileBudgetStore(file));
      expect(after.snapshot().used).toBe(3);
      after.consume();
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ month: '2026-12', used: 4 });
    });

    it('ignores a saved count from an earlier month', () => {
      const store = new JsonFileBudgetStore(file);
      store.save({ month: '2026-11', used: 100 });
      const budget = budgetWith(100, new TestClock('2026-12-01T00:00:00+05:30'), store);
      expect(budget.snapshot()).toEqual({ used: 0, limit: 100, month: '2026-12' });
      expect(() => budget.consume()).not.toThrow();
    });

    it('starts from zero when the file is missing or damaged', () => {
      expect(new JsonFileBudgetStore(file).load()).toBeNull();

      const store = new JsonFileBudgetStore(join(dir, 'budget.json'));
      writeFileSync(join(dir, 'budget.json'), '{"month": "2026-12", "used": "many"');
      expect(store.load()).toBeNull();
      writeFileSync(join(dir, 'budget.json'), '{"month": "December", "used": 4}');
      expect(store.load()).toBeNull();
      expect(budgetWith(100, new TestClock('2026-12-10T12:00:00+05:30'), store).snapshot().used).toBe(0);
    });
  });
});

describe('RequestBudget per-minute cap', () => {
  it('refuses the request over the limit without counting it, and allows it again a minute later', () => {
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    const budget = new RequestBudget({ limit: 1000, store: new MemoryBudgetStore(), clock, perMinute: 3 });
    budget.consume();
    clock.advance(20 * SECOND);
    budget.consume();
    budget.consume();
    expect(() => budget.consume()).toThrow(/this minute/);
    expect(budget.snapshot().used).toBe(3);

    clock.advance(40 * SECOND); // the first request is now a minute old
    expect(() => budget.consume()).not.toThrow();
    expect(() => budget.consume()).toThrow(RateLimitedError);
    expect(budget.snapshot().used).toBe(4);
  });
});

describe('RequestBudget pacing', () => {
  it('spreads the month: a burst up front, then the share of the month gone', () => {
    // 1 December 00:00 IST: nothing of the month gone yet, only the burst is available.
    const clock = new TestClock('2026-12-01T00:00:00+05:30');
    const budget = new RequestBudget({ limit: 3100, store: new MemoryBudgetStore(), clock, paceBurst: 5 });
    for (let i = 0; i < 5; i += 1) budget.consume();
    expect(() => budget.consume()).toThrow(/rationed/);
    expect(budget.snapshot().used).toBe(5);

    // One day of a 31-day month later, 100 more are allowed (3100 / 31).
    clock.advance(DAY);
    for (let i = 0; i < 100; i += 1) budget.consume();
    expect(() => budget.consume()).toThrow(/rationed/);
    expect(budget.snapshot().used).toBe(105);
  });

  it('never allows more than the monthly limit, whatever the burst', () => {
    const clock = new TestClock('2026-12-31T23:00:00+05:30');
    const budget = new RequestBudget({ limit: 3, store: new MemoryBudgetStore(), clock, paceBurst: 100 });
    budget.consume();
    budget.consume();
    budget.consume();
    expect(() => budget.consume()).toThrow(/monthly rail data quota/);
  });
});