/**
 * Fastify app factory. `buildApp(deps)` wires routes to services and nothing
 * else, so tests can build an app around fakes and drive it with `app.inject`.
 */
import Fastify, { LogController, type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import type { AccountService } from '../accounts/AccountService.js';
import type { AdminStats } from '../admin/AdminStats.js';
import { clientOf, type UsageTracker } from '../admin/UsageTracker.js';
import type { ErrorEnvelope, ProviderName } from '../domain/contract.js';
import { AppError, httpStatusFor, type ErrorCode } from '../domain/errors.js';
import { maskPnrsInText } from '../domain/pnr.js';
import type { Clock } from '../domain/time.js';
import type { ProviderStatus } from '../providers/router/ProviderRouter.js';
import type { PushService } from '../push/PushService.js';
import type { PushWatcher } from '../push/PushWatcher.js';
import type { RailService } from '../services/RailService.js';
import type { ShareService } from '../shares/ShareService.js';
import type { CacheSnapshot } from '../services/CacheSnapshot.js';
import type { StationBoardPoller } from '../stats/StationBoardPoller.js';
import type { StationStatsService } from '../stats/StationStatsService.js';
import type { WeatherService } from '../weather/WeatherService.js';
import { registerRateLimit } from './rateLimit.js';
import { registerRoutes } from './routes.js';

export interface AppDeps {
  rail: RailService;
  shares: ShareService;
  accounts: AccountService;
  /** Push registrations; without it the device and Live Activity routes are absent. */
  push?: PushService;
  /** Started by the server (not by `buildApp`), stopped when the app closes. */
  watcher?: PushWatcher;
  /** Reads hub station boards on a schedule; started by the server, stopped when the app closes. */
  stationPoller?: StationBoardPoller;
  /** Saves the long-lived provider cache; started by the server, saved once more when the app closes. */
  cacheSnapshot?: CacheSnapshot;
  /** Station delay stats; without it `GET /v1/stations/stats` is absent. Saved when the app closes. */
  stationStats?: StationStatsService;
  /** WeatherKit for `GET /v1/weather`; without it (or unconfigured) that route answers 503. */
  weather?: WeatherService;
  /** Reported as `meta.source` and by `/health`. */
  providerName: ProviderName;
  /** Upstream requests used this month and the monthly cap, of the first provider. */
  budget: () => { used: number; limit: number };
  /** Every provider with its budget and circuit state, for `/health`. */
  providers?: () => ProviderStatus[];
  clock: Clock;
  /** Omit for a silent app (tests). */
  logger?: FastifyBaseLogger;
  /** Requests per client IP per minute; 0 or omitted turns the limit off. */
  rateLimitPerMinute?: number;
  /** Push registrations (PUT of devices, Live Activities, start tokens, Live Updates) per client IP per minute; 0 or omitted turns it off. */
  pushRegistrationsPerMinute?: number;
  /** Take the client address from `X-Forwarded-For` (only behind a trusted reverse proxy). */
  trustProxy?: boolean;
  /** Anonymous daily client counts; fed by every `/v1/` request, saved when the app closes. */
  usage?: UsageTracker;
  /** `GET /v1/admin/stats`; without it the route is absent. */
  admin?: { token: string; origins: string[]; stats: () => Promise<AdminStats> };
}

/** A request URL fit for the log: PNRs masked, push tokens and weather positions left out. */
export const loggableUrl = (url: string): string =>
  maskPnrsInText(url)
    .replace(/\/v1\/(devices|live-activities\/start-tokens|live-activities|live-updates)\/[^/?#]*/g, '/v1/$1/:token')
    .replace(/^\/v1\/weather\?.*$/, '/v1/weather');

const errorBody = (code: ErrorCode, message: string): ErrorEnvelope => ({ error: { code, message } });

/** A sentence for errors raised by Fastify itself (malformed body, wrong content type, ...). */
function describeFrameworkError(error: FastifyError): { status: number; code: ErrorCode; message: string } {
  const status = error.statusCode ?? 500;
  if (status === 404) return { status, code: 'not_found', message: 'That address does not exist.' };
  if (status === 429) return { status, code: 'rate_limited', message: 'Too many requests. Please slow down.' };
  if (status === 413) return { status, code: 'bad_request', message: 'The request body is too large.' };
  if (status === 415) return { status, code: 'bad_request', message: 'Send the request body as JSON.' };
  if (error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
    return { status, code: 'bad_request', message: 'The request body is not valid JSON.' };
  }
  return { status, code: 'bad_request', message: 'The request could not be understood.' };
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    ...(deps.logger ? { loggerInstance: deps.logger } : { logger: false }),
    // Fastify's own request log prints the raw URL, which can contain a PNR.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 8 * 1024,
    // Push tokens in the path are up to 200 characters; longer ones get our own 400.
    routerOptions: { maxParamLength: 512 },
    trustProxy: deps.trustProxy ?? false,
  });

  registerRateLimit(app, { perMinute: deps.rateLimitPerMinute ?? 0, clock: deps.clock });

  if (deps.usage) {
    const usage = deps.usage;
    // User-Agents that look like an Apple client but carry no build, logged once
    // each so the dashboard's build parsing can be taught them. They hold no user data.
    const unparsed = new Set<string>();
    app.addHook('onRequest', async (request) => {
      if (!request.url.startsWith('/v1/') || request.url.startsWith('/v1/admin')) return;
      const userAgent = request.headers['user-agent'];
      usage.record(request.ip, userAgent);
      if (userAgent && unparsed.size < 50 && !unparsed.has(userAgent)) {
        const client = clientOf(userAgent);
        if (client.platform !== 'other' && client.build === null) {
          unparsed.add(userAgent);
          request.log.info({ userAgent: userAgent.slice(0, 200) }, 'usage: app client without a build');
        }
      }
    });
  }

  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        url: loggableUrl(request.url),
        status: reply.statusCode,
        ms: Math.round(reply.elapsedTime),
      },
      'request',
    );
  });

  app.setNotFoundHandler(async (_request, reply) => {
    return reply.status(404).send(errorBody('not_found', 'That address does not exist.'));
  });

  app.setErrorHandler(async (error: unknown, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.httpStatus).send(errorBody(error.code, error.message));
    }
    const frameworkError = error as FastifyError;
    if (typeof frameworkError.statusCode === 'number' && frameworkError.statusCode >= 400 && frameworkError.statusCode < 500) {
      const described = describeFrameworkError(frameworkError);
      return reply.status(described.status).send(errorBody(described.code, described.message));
    }
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    request.log.error({ url: loggableUrl(request.url), error: maskPnrsInText(detail) }, 'unhandled error');
    return reply.status(httpStatusFor('internal')).send(errorBody('internal', 'Something went wrong on our side.'));
  });

  app.addHook('onClose', async () => {
    deps.watcher?.stop();
    deps.stationPoller?.stop();
    deps.cacheSnapshot?.stop();
    deps.stationStats?.close();
    deps.usage?.stop();
  });

  registerRoutes(app, deps);
  return app;
}
