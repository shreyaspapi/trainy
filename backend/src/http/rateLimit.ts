/**
 * Per-client request limits: a fixed one-minute window per IP address, kept
 * in memory. The global one stops one misbehaving or scripted client from
 * hogging the server (and, through cache misses, the upstream quota); a
 * stricter one guards the push registration routes.
 *
 * Indian mobile carriers put many phones behind one public address
 * (carrier-grade NAT), so the default limits are generous. Behind a reverse
 * proxy, enable `trustProxy` or every client shares the proxy's address.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ErrorEnvelope } from '../domain/contract.js';
import { MINUTE_MS, type Clock } from '../domain/time.js';

export interface RateLimitOptions {
  /** Requests per client per minute; 0 turns the limit off. */
  perMinute: number;
  clock: Clock;
  /** Clients tracked at once before old windows are dropped. */
  maxClients?: number;
}

interface Window {
  start: number;
  count: number;
}

type LimitHook = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;

/**
 * An `onRequest` hook that answers `429 rate_limited` once an IP has made
 * `perMinute` requests through it in the current minute; `null` when the
 * limit is off.
 */
export function rateLimitHook(options: RateLimitOptions): LimitHook | null {
  const limit = Math.floor(options.perMinute);
  if (limit <= 0) return null;
  const maxClients = options.maxClients ?? 50_000;
  const windows = new Map<string, Window>();

  const prune = (now: number): void => {
    for (const [key, window] of windows) {
      if (now - window.start >= MINUTE_MS) windows.delete(key);
    }
    // Still too many live windows: drop the oldest (Map keeps insertion order).
    while (windows.size > maxClients) {
      const oldest = windows.keys().next();
      if (oldest.done) break;
      windows.delete(oldest.value);
    }
  };

  return async (request, reply) => {
    const now = options.clock.now();
    let window = windows.get(request.ip);
    if (!window || now - window.start >= MINUTE_MS) {
      window = { start: now, count: 0 };
      windows.delete(request.ip);
      windows.set(request.ip, window);
      if (windows.size > maxClients) prune(now);
    }
    window.count += 1;
    reply.header('x-ratelimit-limit', String(limit));
    reply.header('x-ratelimit-remaining', String(Math.max(0, limit - window.count)));
    if (window.count > limit) {
      reply.header('retry-after', String(Math.max(1, Math.ceil((window.start + MINUTE_MS - now) / 1000))));
      const body: ErrorEnvelope = {
        error: { code: 'rate_limited', message: 'Too many requests from this device. Please wait a moment.' },
      };
      return reply.status(429).send(body);
    }
    return undefined;
  };
}

/** The global limit, on every route except `/health`. */
export function registerRateLimit(app: FastifyInstance, options: RateLimitOptions): void {
  const hook = rateLimitHook(options);
  if (!hook) return;
  app.addHook('onRequest', async (request, reply) => {
    if (request.url === '/health') return;
    return hook(request, reply);
  });
}
