/**
 * Monthly cap on upstream requests. RailRadar's free tier allows 100 requests
 * a month and counts every request made with a valid key, whatever its status,
 * so each attempt (retries included) is counted here before it is sent.
 *
 * The counter is persisted through a `BudgetStore` so a restart does not reset
 * it, and it starts again from zero when the calendar month (IST) changes.
 */
import { RateLimitedError } from '../domain/errors.js';
import { IST_OFFSET_MINUTES, MINUTE_MS, istMonthKey, type Clock } from '../domain/time.js';

export interface BudgetState {
  /** Calendar month in IST, `YYYY-MM`. */
  month: string;
  used: number;
}

export interface BudgetStore {
  /** The last saved state, or `null` when there is none (or it cannot be read). */
  load(): BudgetState | null;
  save(state: BudgetState): void;
}

export interface BudgetSnapshot {
  used: number;
  limit: number;
  month: string;
}

export interface RequestBudgetOptions {
  limit: number;
  store: BudgetStore;
  clock: Clock;
  /**
   * Requests allowed in any 60 seconds: the provider's own rate limit. Going
   * over it still costs quota (the provider counts refused requests), so the
   * request is not sent. Unlimited when omitted.
   */
  perMinute?: number;
  /**
   * Spreads the month's quota over the month. At any moment at most
   * `limit × share of the month gone + paceBurst` may be used, so a spike on
   * day one cannot spend the whole month. No pacing when omitted.
   */
  paceBurst?: number;
}

export class RequestBudget {
  private readonly limit: number;
  private readonly store: BudgetStore;
  private readonly clock: Clock;
  private readonly perMinute: number | undefined;
  private readonly paceBurst: number | undefined;
  /** Send times of the requests made in the last minute, oldest first. Not persisted. */
  private recent: number[] = [];
  private state: BudgetState;

  constructor(options: RequestBudgetOptions) {
    this.limit = Math.max(0, Math.floor(options.limit));
    this.store = options.store;
    this.clock = options.clock;
    this.perMinute = options.perMinute === undefined ? undefined : Math.max(0, Math.floor(options.perMinute));
    this.paceBurst = options.paceBurst === undefined ? undefined : Math.max(0, Math.floor(options.paceBurst));
    const saved = this.store.load();
    const month = istMonthKey(this.clock.now());
    this.state = saved && saved.month === month ? { month, used: Math.max(0, Math.floor(saved.used)) } : { month, used: 0 };
  }

  /**
   * Counts one upstream request, or throws `RateLimitedError` when the month's
   * budget is spent, the month's pace is ahead of the calendar, or the
   * per-minute limit is reached. Callers then serve cached data marked stale.
   */
  consume(): void {
    const refusal = this.refusal();
    if (refusal) throw refusal;
    if (this.perMinute !== undefined) this.recent.push(this.clock.now());
    this.state = { ...this.state, used: this.state.used + 1 };
    this.store.save(this.state);
  }

  /** Whether `consume()` would succeed right now. Spends nothing. */
  available(): boolean {
    return this.refusal() === null;
  }

  /** The error `consume()` would throw now, or `null` when a request may be made. */
  private refusal(): RateLimitedError | null {
    this.rollOver();
    const now = this.clock.now();
    if (this.state.used >= this.limit) {
      return new RateLimitedError('The monthly rail data quota is used up. Fresh data returns next month.');
    }
    if (this.paceBurst !== undefined && this.state.used >= this.pacedAllowance(now)) {
      return new RateLimitedError('Rail data is being rationed so it lasts the month. Showing the last known data.');
    }
    if (this.perMinute !== undefined) {
      while (this.recent.length > 0 && (this.recent[0] as number) <= now - MINUTE_MS) this.recent.shift();
      if (this.recent.length >= this.perMinute) {
        return new RateLimitedError('Too many rail data requests this minute. Please try again shortly.');
      }
    }
    return null;
  }

  /** How much of the month's quota may be used by `now` when pacing. */
  private pacedAllowance(now: number): number {
    const [year, month] = this.state.month.split('-').map(Number) as [number, number];
    const offset = IST_OFFSET_MINUTES * MINUTE_MS;
    const start = Date.UTC(year, month - 1, 1) - offset;
    const end = Date.UTC(year, month, 1) - offset;
    const share = Math.min(1, Math.max(0, (now - start) / (end - start)));
    return Math.floor(this.limit * share) + (this.paceBurst ?? 0);
  }

  /**
   * Takes the upstream's own count of requests left this month into account.
   * It can only raise `used`: the upstream bills by billing period rather than
   * calendar month, and other clients may share the key.
   */
  reconcile(upstreamRemaining: number): void {
    this.rollOver();
    const used = Math.min(this.limit, this.limit - Math.floor(upstreamRemaining));
    if (used > this.state.used) {
      this.state = { ...this.state, used };
      this.store.save(this.state);
    }
  }

  snapshot(): BudgetSnapshot {
    this.rollOver();
    return { used: this.state.used, limit: this.limit, month: this.state.month };
  }

  private rollOver(): void {
    const month = istMonthKey(this.clock.now());
    if (month !== this.state.month) {
      this.state = { month, used: 0 };
      this.store.save(this.state);
    }
  }
}
