/**
 * Per-provider circuit breaker. After `failureThreshold` failures in a row the
 * circuit opens and the provider is skipped for `cooldownMs`. Then it is
 * half-open: one trial request may go out; success closes the circuit, failure
 * opens it for another cool-down.
 *
 * Only real failures count (timeouts, 5xx, unreadable answers). "Not found",
 * "unsupported" and our own budget refusals say nothing about the provider's
 * health and neither open nor close the circuit.
 */
import type { Clock } from '../../domain/time.js';

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  clock: Clock;
  failureThreshold?: number;
  cooldownMs?: number;
}

export class CircuitBreaker {
  private readonly clock: Clock;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private failures = 0;
  /** Set while the circuit is open or half-open: when the current cool-down ends. */
  private openUntil: number | null = null;
  private trialInFlight = false;

  constructor(options: CircuitBreakerOptions) {
    this.clock = options.clock;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 60_000);
  }

  state(): CircuitState {
    if (this.openUntil === null) return 'closed';
    return this.clock.now() < this.openUntil ? 'open' : 'half_open';
  }

  /** Whether a request may go out now. In the half-open state only one trial at a time. */
  tryAcquire(): boolean {
    const state = this.state();
    if (state === 'closed') return true;
    if (state === 'open' || this.trialInFlight) return false;
    this.trialInFlight = true;
    return true;
  }

  /** Whether `tryAcquire()` would succeed. Changes nothing. */
  allows(): boolean {
    const state = this.state();
    return state === 'closed' || (state === 'half_open' && !this.trialInFlight);
  }

  /** The provider answered (a "not found" is an answer too). */
  success(): void {
    this.failures = 0;
    this.openUntil = null;
    this.trialInFlight = false;
  }

  failure(): void {
    const wasTrial = this.openUntil !== null;
    this.trialInFlight = false;
    this.failures += 1;
    if (wasTrial || this.failures >= this.failureThreshold) this.openUntil = this.clock.now() + this.cooldownMs;
  }

  /** Opens the circuit at once, for at least `ms` (the provider refused our key or credits). */
  trip(ms: number): void {
    this.trialInFlight = false;
    this.failures = Math.max(this.failures, this.failureThreshold);
    this.openUntil = this.clock.now() + Math.max(ms, this.cooldownMs);
  }

  /** The request ended without saying anything about the provider's health. */
  release(): void {
    this.trialInFlight = false;
  }
}
