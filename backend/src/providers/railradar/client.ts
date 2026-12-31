/**
 * HTTP client for the RailRadar REST API.
 *
 * Documented at https://railradar.in/docs (authentication, errors, rate limits):
 * - auth: `Authorization: Bearer <key>`
 * - success: `{ success: true, data, meta }`; failure: `{ success: false, error: { code, message }, meta }`
 * - every request made with a valid key counts against the quota, whatever its status
 * - `X-RateLimit-Remaining-Month` reports what is left of the monthly quota
 *
 * The client adds a timeout, one retry on 5xx and network failures, and turns
 * every failure into one of the typed domain errors.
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
import { silentLogger, type Logger } from '../../logger.js';

export type QueryValue = string | number | boolean | undefined;

export interface RailRadarClientOptions {
  /** Including the version prefix, e.g. `https://api.railradar.in/v1`. */
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Pause before the single retry. */
  retryDelayMs?: number;
  /**
   * Called before every attempt, retries included, because each one spends
   * quota. Throw (e.g. `RateLimitedError`) to stop the request from being sent.
   */
  beforeRequest?: () => void;
  /** Called with the upstream's own count of requests left this month, when it reports one. */
  onQuotaRemaining?: (remaining: number) => void;
  logger?: Logger;
}

const SuccessEnvelope = z.object({ success: z.literal(true), data: z.unknown() });
const FailureEnvelope = z.object({ error: z.object({ code: z.string(), message: z.string().optional() }) });

/** How long the router leaves RailRadar alone after it refused our key or credits. */
const BLOCKED_RETRY_MS = 15 * 60_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Encodes one path segment (train number, station code, PNR). */
export const segment = (value: string): string => encodeURIComponent(value);

/**
 * Field names and types of a payload, without any of its values, so a changed
 * format can be read from the logs. Digits in names are masked in case an
 * object is keyed by a PNR.
 */
export function shapeOf(value: unknown, depth = 4): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length === 0 ? [] : [depth > 0 ? shapeOf(value[0], depth - 1) : '...'];
  if (typeof value !== 'object') return typeof value;
  if (depth === 0) return '...';
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 40)
      .map(([key, field]) => [key.replace(/\d/g, '#'), shapeOf(field, depth - 1)]),
  );
}

export class RailRadarClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly beforeRequest: () => void;
  private readonly onQuotaRemaining: (remaining: number) => void;
  private readonly logger: Logger;

  constructor(options: RailRadarClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.retryDelayMs = options.retryDelayMs ?? 300;
    this.beforeRequest = options.beforeRequest ?? (() => {});
    this.onQuotaRemaining = options.onQuotaRemaining ?? (() => {});
    this.logger = options.logger ?? silentLogger;
  }

  /**
   * GETs `path` (relative to the base URL) and returns the `data` member of
   * the response envelope, validated against `schema`.
   */
  async get<T>(path: string, query: Record<string, QueryValue>, schema: z.ZodType<T>): Promise<T> {
    const url = this.buildUrl(path, query);
    // Paths can contain a PNR; it must never reach the logs in full.
    const safePath = maskPnrsInText(path);

    for (let attempt = 1; ; attempt += 1) {
      const canRetry = attempt === 1;
      this.beforeRequest();

      let response: Response;
      try {
        response = await this.fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${this.apiKey}` },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (cause) {
        const timedOut = cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
        this.logger.warn({ path: safePath, attempt, timedOut }, 'railradar request failed');
        if (canRetry) {
          await sleep(this.retryDelayMs);
          continue;
        }
        throw new UpstreamUnavailableError(
          timedOut ? 'The rail data provider took too long to respond.' : 'The rail data provider could not be reached.',
          { cause },
        );
      }

      this.reportQuota(response);
      const body = await this.readJson(response);

      if (response.ok) {
        const envelope = SuccessEnvelope.safeParse(body);
        if (!envelope.success) {
          this.logger.warn({ path: safePath, status: response.status }, 'railradar response is not a success envelope');
          throw new UpstreamUnavailableError('The rail data provider sent a response we could not read.');
        }
        const data = schema.safeParse(envelope.data.data);
        if (!data.success) {
          // Log where the payload differs, never the payload itself (it can hold passenger data).
          const issues = data.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.code}`);
          this.logger.warn({ path: safePath, issues, shape: shapeOf(envelope.data.data) }, 'railradar payload does not match the documented shape');
          throw new UpstreamUnavailableError('The rail data provider sent a response we could not read.');
        }
        return data.data;
      }

      const failure = FailureEnvelope.safeParse(body);
      const code = failure.success ? failure.data.error.code : null;
      this.logger.warn({ path: safePath, status: response.status, code, attempt }, 'railradar returned an error');

      // The docs ask not to retry DB_SCHEMA_ERROR: the same request fails the same way.
      if (response.status >= 500 && canRetry && code !== 'DB_SCHEMA_ERROR') {
        await sleep(this.retryDelayMs);
        continue;
      }
      throw this.errorFor(response.status, code);
    }
  }

  private buildUrl(path: string, query: Record<string, QueryValue>): string {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  private reportQuota(response: Response): void {
    const header = response.headers.get('x-ratelimit-remaining-month');
    if (header === null || header.trim() === '') return;
    const remaining = Number(header);
    if (Number.isInteger(remaining) && remaining >= 0) this.onQuotaRemaining(remaining);
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  private errorFor(status: number, code: string | null): AppError {
    if (status === 404) return new NotFoundError('The rail data provider has no record of that.');
    // 422 TRAIN_NOT_RUNNING: the train does not depart its origin on the requested date.
    if (status === 422) return new NotFoundError('That train does not run on the requested date.');
    if (status === 429) return new RateLimitedError();
    if (status === 400) return new BadRequestError('The rail data provider did not accept that request.');
    if (status === 403 && code === 'HISTORICAL_NOT_INCLUDED') {
      return new BadRequestError('Live data for that date is no longer available.');
    }
    // Bad key, no credits or a blocked account: the router opens this provider's circuit and moves on.
    if (status === 401 || status === 402 || status === 403) return new ProviderBlockedError(BLOCKED_RETRY_MS);
    return new UpstreamUnavailableError();
  }
}
