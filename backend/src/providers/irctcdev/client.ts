/**
 * HTTP client for the irctc.dev REST API (https://irctc.dev/docs, OpenAPI at
 * https://irctc.dev/openapi.json).
 *
 * What the docs say and what real responses showed (December 2026):
 * - auth: `x-api-key: <key>`; JSON in, JSON out, every endpoint is a GET
 * - success bodies carry `success: true`, with the payload under `data` for
 *   some endpoints and at the top level for others (board, fare, cancelled)
 * - failure bodies are `{ success: false, error: "<sentence>", code: "<CODE>" }`
 * - `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` headers
 *   (IETF draft) describe a per-endpoint-group window. Seen on the free plan:
 *   live train + live station board share 10 per 60 s, the schedule allows
 *   60 per 600 s, search/stations/between share 600 per 600 s.
 * - no header reports the remaining credits.
 *
 * The client adds a timeout and turns every failure into a typed domain
 * error. It does not retry: the router falls through to the next provider,
 * which is the better retry. When a window is used up (remaining 0, or a 429)
 * that group is not asked again until the window resets, so no request is
 * sent that would be refused.
 */
import { z } from 'zod';
import {
  AppError,
  BadRequestError,
  NotFoundError,
  ProviderBlockedError,
  RateLimitedError,
  UpstreamUnavailableError,
} from '../../domain/errors.js';
import { maskPnrsInText } from '../../domain/pnr.js';
import { MINUTE_MS, systemClock, type Clock } from '../../domain/time.js';
import { silentLogger, type Logger } from '../../logger.js';

export type QueryValue = string | number | boolean | undefined;

/** Endpoint groups that share one upstream rate-limit window (observed, see above). */
export type IrctcDevBucket = 'live' | 'schedule' | 'lookup' | 'pnr' | 'cancelled';

export interface IrctcDevClientOptions {
  /** Without a trailing slash, e.g. `https://api.irctc.dev`. */
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Called before every request; throw (e.g. `RateLimitedError`) to stop it from being sent. */
  beforeRequest?: () => void;
  clock?: Clock;
  logger?: Logger;
}

/** How long to leave the provider alone after it refused our key or credits and named no time. */
export const BLOCKED_RETRY_MS = 15 * MINUTE_MS;

const FailureBody = z.object({
  success: z.literal(false).optional(),
  error: z.union([z.string(), z.object({ code: z.string().optional(), message: z.string().optional() })]).optional(),
  code: z.string().optional(),
  message: z.string().optional(),
});

/** Words in a 429 body that mean "out of credits" rather than "slow down". */
const OUT_OF_CREDITS = /credit|quota|balance|insufficient|exhaust|payment|plan/i;

/** Encodes one path segment (train number, station code, PNR). */
export const segment = (value: string): string => encodeURIComponent(value);

export class IrctcDevClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly beforeRequest: () => void;
  private readonly clock: Clock;
  private readonly logger: Logger;
  /** Epoch ms until which a bucket must not be asked (its window is used up). */
  private readonly blockedUntil = new Map<IrctcDevBucket, number>();

  constructor(options: IrctcDevClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.beforeRequest = options.beforeRequest ?? (() => {});
    this.clock = options.clock ?? systemClock;
    this.logger = options.logger ?? silentLogger;
  }

  /** GETs `path` and returns the whole JSON body, validated against `schema`. */
  async get<T>(path: string, query: Record<string, QueryValue>, schema: z.ZodType<T>, bucket: IrctcDevBucket): Promise<T> {
    // Paths can contain a PNR; it must never reach the logs in full.
    const safePath = maskPnrsInText(path);
    const now = this.clock.now();
    const until = this.blockedUntil.get(bucket);
    if (until !== undefined && now < until) {
      throw new RateLimitedError('Too many rail data requests this minute. Please try again shortly.');
    }

    this.beforeRequest();

    let response: Response;
    try {
      response = await this.fetchFn(this.buildUrl(path, query), {
        method: 'GET',
        headers: { accept: 'application/json', 'x-api-key': this.apiKey },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      const timedOut = cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
      this.logger.warn({ provider: 'irctcdev', path: safePath, timedOut }, 'irctcdev request failed');
      throw new UpstreamUnavailableError(
        timedOut ? 'The rail data provider took too long to respond.' : 'The rail data provider could not be reached.',
        { cause },
      );
    }

    this.trackWindow(bucket, response);
    const body = await this.readJson(response);

    if (response.ok) {
      const failed = typeof body === 'object' && body !== null && (body as { success?: unknown }).success === false;
      if (failed) throw this.errorFor(response.status, body, response, bucket, safePath);
      const data = schema.safeParse(body);
      if (!data.success) {
        // Log where the payload differs, never the payload itself (it can hold passenger data).
        const issues = data.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.code}`);
        this.logger.warn({ provider: 'irctcdev', path: safePath, issues }, 'irctcdev payload has an unexpected shape');
        throw new UpstreamUnavailableError('The rail data provider sent a response we could not read.');
      }
      return data.data;
    }

    throw this.errorFor(response.status, body, response, bucket, safePath);
  }

  private buildUrl(path: string, query: Record<string, QueryValue>): string {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  /** Seconds from a `RateLimit-Reset` or `Retry-After` header, as ms; `null` when absent. */
  private headerSeconds(response: Response, name: string): number | null {
    const raw = response.headers.get(name);
    if (raw === null || raw.trim() === '') return null;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(raw);
    return Number.isNaN(date) ? null : Math.max(0, date - this.clock.now());
  }

  /** Stops asking a bucket whose window the upstream reports as used up. */
  private trackWindow(bucket: IrctcDevBucket, response: Response): void {
    const remaining = Number(response.headers.get('ratelimit-remaining') ?? Number.NaN);
    if (response.status === 429 || (Number.isInteger(remaining) && remaining <= 0)) {
      const waitMs =
        this.headerSeconds(response, 'retry-after') ?? this.headerSeconds(response, 'ratelimit-reset') ?? MINUTE_MS;
      this.blockedUntil.set(bucket, this.clock.now() + waitMs);
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  private errorFor(status: number, body: unknown, response: Response, bucket: IrctcDevBucket, safePath: string): AppError {
    const failure = FailureBody.safeParse(body);
    const code = failure.success
      ? (failure.data.code ?? (typeof failure.data.error === 'object' ? failure.data.error.code : undefined) ?? null)
      : null;
    const message = failure.success
      ? [failure.data.message, typeof failure.data.error === 'string' ? failure.data.error : failure.data.error?.message]
          .filter(Boolean)
          .join(' ')
      : '';
    this.logger.warn({ provider: 'irctcdev', path: safePath, status, code }, 'irctcdev returned an error');

    const retryAfter = this.headerSeconds(response, 'retry-after');
    if (status === 401 || status === 402 || status === 403) {
      return new ProviderBlockedError(retryAfter ?? BLOCKED_RETRY_MS);
    }
    if (status === 429) {
      if (OUT_OF_CREDITS.test(`${code ?? ''} ${message}`)) {
        this.blockedUntil.delete(bucket);
        return new ProviderBlockedError(retryAfter ?? BLOCKED_RETRY_MS);
      }
      return new RateLimitedError();
    }
    // `success: false` with a 200 status: "not found" when the body says so, else a failure.
    const saysNotFound = /not.?found|no.?data|no.?record|does not exist|invalid.?(train|pnr|station)/i.test(`${code ?? ''} ${message}`);
    if (status === 404 || (status < 300 && saysNotFound)) return new NotFoundError('The rail data provider has no record of that.');
    if (status === 400 || status === 422) return new BadRequestError('The rail data provider did not accept that request.');
    return new UpstreamUnavailableError();
  }
}
