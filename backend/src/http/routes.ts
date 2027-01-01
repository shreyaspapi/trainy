/** The HTTP contract: one handler per endpoint, each a thin validate → service → envelope. */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { androidAppleRedirect, parseFormBody } from '../accounts/AppleWebRedirect.js';
import { ContactEmailSchema, SyncDataSchema, type Health, type Meta } from '../domain/contract.js';
import { BadRequestError, UnauthorizedError, UpstreamUnavailableError } from '../domain/errors.js';
import { startDateAt } from '../domain/refresh.js';
import { istDateOf, toIstIso } from '../domain/time.js';
import type { ServiceResult } from '../services/RailService.js';
import type { AppDeps } from './app.js';
import { rateLimitHook } from './rateLimit.js';
import {
  AppleSignInBody,
  BetweenQuery,
  BoardQuery,
  DeviceBody,
  DeviceTokenParams,
  FcmTokenParams,
  FollowParams,
  LiveActivityBody,
  LiveUpdatesBody,
  PnrParams,
  PushTokenParams,
  SearchQuery,
  ShareBody,
  ShareKeyHeaders,
  ShareParams,
  StartTokenBody,
  StationParams,
  StationStatsQuery,
  TrainParams,
  TrainQuery,
  WeatherQuery,
  bearerToken,
  deviceToken,
  parseRequest,
  shareViewer,
} from './validation.js';

/** Synced data holds up to 3,000 past trips; everything else stays at the 8 KB default. */
const SYNC_BODY_LIMIT = 2 * 1024 * 1024;
/** A share with a full passport (1,000 station codes, 30 periods, 12 journeys) stays well under this. */
const SHARE_BODY_LIMIT = 32 * 1024;
/** Apple's form post: an identity token (about 1 KB), a code, our state and, once, the user's name and email. */
const APPLE_FORM_BODY_LIMIT = 32 * 1024;

export function registerRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { rail, shares, accounts, clock } = deps;

  /** Wraps a service result in the success envelope. */
  const envelope = <T>(result: ServiceResult<T>): { data: T; meta: Meta } => ({
    data: result.data,
    meta: {
      source: result.source,
      fetchedAt: toIstIso(result.fetchedAt),
      readingAt: toIstIso(result.readingAt),
      cached: result.cached,
      stale: result.stale,
    },
  });

  /** Envelope for data that originates here (shares) rather than at the rail provider. */
  const fresh = <T>(data: T) =>
    envelope({ data, fetchedAt: clock.now(), readingAt: clock.now(), cached: false, stale: false, source: deps.providerName });

  if (deps.admin) {
    const admin = deps.admin;
    const digest = (value: string) => createHash('sha256').update(value).digest();
    const expected = digest(admin.token);
    // Only the dashboard's own origins may read the answer from a browser.
    const allowOrigin = (request: FastifyRequest, reply: FastifyReply) => {
      const origin = request.headers.origin;
      reply.header('Vary', 'Origin');
      if (typeof origin === 'string' && admin.origins.includes(origin)) reply.header('Access-Control-Allow-Origin', origin);
    };
    app.options('/v1/admin/stats', async (request, reply) => {
      allowOrigin(request, reply);
      reply.header('Access-Control-Allow-Methods', 'GET');
      reply.header('Access-Control-Allow-Headers', 'Authorization');
      reply.header('Access-Control-Max-Age', '600');
      return reply.status(204).send();
    });
    app.get('/v1/admin/stats', async (request, reply) => {
      allowOrigin(request, reply);
      reply.header('Cache-Control', 'no-store');
      const header = request.headers.authorization;
      const given = typeof header === 'string' ? /^Bearer (\S+)$/.exec(header.trim())?.[1] : undefined;
      if (!given || !timingSafeEqual(digest(given), expected)) throw new UnauthorizedError('That admin token is not right.');
      return { data: await admin.stats() };
    });
  }

  app.get('/health', async (): Promise<Health> => {
    const { used, limit } = deps.budget();
    const providers = deps.providers?.() ?? [{ name: deps.providerName, budget: { used, limit }, circuit: 'closed' as const }];
    return { status: 'ok', provider: deps.providerName, budget: { used, limit }, providers };
  });

  app.get('/v1/trains/search', async (request) => {
    const { q } = parseRequest(SearchQuery, request.query);
    return envelope(await rail.searchTrains(q));
  });

  app.get('/v1/stations/search', async (request) => {
    const { q } = parseRequest(SearchQuery, request.query);
    return envelope(await rail.searchStations(q));
  });

  app.get('/v1/trains/between', async (request) => {
    const { from, to, date } = parseRequest(BetweenQuery, request.query);
    return envelope(await rail.getTrainsBetween(from, to, date ?? istDateOf(clock.now())));
  });

  app.get('/v1/trains/:number', async (request) => {
    const { number } = parseRequest(TrainParams, request.params);
    const { date, from } = parseRequest(TrainQuery, request.query);
    if (date === undefined || from === undefined) return envelope(await rail.getTrain(number, date));
    // `date` is the day the train leaves `from` (a booking's boarding date): find the run's start date.
    const start = startDateAt(await rail.getTimetable(number), from, date);
    if (start === null) throw new BadRequestError('That station is not on the route of this train.');
    return envelope(await rail.getTrain(number, start));
  });

  app.get('/v1/trains/:number/punctuality', async (request) => {
    const { number } = parseRequest(TrainParams, request.params);
    return envelope(await rail.getPunctuality(number));
  });

  app.get('/v1/pnr/:pnr', async (request) => {
    const { pnr } = parseRequest(PnrParams, request.params);
    return envelope(await rail.getPnr(pnr));
  });

  // Station delay stats come only from data already fetched: no upstream request.
  const { stationStats } = deps;
  if (stationStats) {
    app.get('/v1/trains/running', async () => fresh(stationStats.runningTrains()));
    app.get('/v1/stations/stats', async (request) => {
      const { window, region } = parseRequest(StationStatsQuery, request.query);
      return fresh(stationStats.stats(window, region));
    });
  }

  app.get('/v1/stations/:code/board', async (request) => {
    const { code } = parseRequest(StationParams, request.params);
    const { type, hours } = parseRequest(BoardQuery, request.query);
    return envelope(await rail.getStationBoard(code, type, hours));
  });

  app.post('/v1/shares', { bodyLimit: SHARE_BODY_LIMIT }, async (request, reply) => {
    const body = parseRequest(ShareBody, request.body);
    const share = await shares.create(body);
    return reply.status(201).send(fresh(share));
  });

  // `X-Viewer-Code` and `X-Viewer-Key` (the reader's own share) are optional:
  // without them, or when they do not check out, the reader is anonymous.
  app.get('/v1/shares/:code', async (request) => {
    const { code } = parseRequest(ShareParams, request.params);
    return fresh(await shares.get(code, shareViewer(request.headers)));
  });

  app.put('/v1/shares/:code', { bodyLimit: SHARE_BODY_LIMIT }, async (request) => {
    const { code } = parseRequest(ShareParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    const body = parseRequest(ShareBody, request.body);
    return fresh(await shares.update(code, key, body));
  });

  app.delete('/v1/shares/:code', async (request, reply) => {
    const { code } = parseRequest(ShareParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.delete(code, key);
    return reply.status(204).send();
  });

  // Friends both ways: the owner of `:code` tells `:friend`'s share that they
  // added it, and the friend's phone reads `followers` to add them back.
  app.put('/v1/shares/:code/follows/:friend', async (request, reply) => {
    const { code, friend } = parseRequest(FollowParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.follow(code, key, friend);
    return reply.status(204).send();
  });

  app.delete('/v1/shares/:code/follows/:friend', async (request, reply) => {
    const { code, friend } = parseRequest(FollowParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.unfollow(code, key, friend);
    return reply.status(204).send();
  });

  app.delete('/v1/shares/:code/followers/:friend', async (request, reply) => {
    const { code, friend } = parseRequest(FollowParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.removeFollower(code, key, friend);
    return reply.status(204).send();
  });

  app.get('/v1/shares/:code/followers', async (request) => {
    const { code } = parseRequest(ShareParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    return fresh({ followers: await shares.followers(code, key) });
  });

  // The owner of `:code` hides their trains and passport from one friend.
  app.put('/v1/shares/:code/hidden/:friend', async (request, reply) => {
    const { code, friend } = parseRequest(FollowParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.hide(code, key, friend);
    return reply.status(204).send();
  });

  app.delete('/v1/shares/:code/hidden/:friend', async (request, reply) => {
    const { code, friend } = parseRequest(FollowParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    await shares.unhide(code, key, friend);
    return reply.status(204).send();
  });

  app.get('/v1/shares/:code/hidden', async (request) => {
    const { code } = parseRequest(ShareParams, request.params);
    const { 'x-share-key': key } = parseRequest(ShareKeyHeaders, request.headers);
    return fresh({ hidden: await shares.hidden(code, key) });
  });

  // Accounts. Everything under /v1/me needs `Authorization: Bearer <token>`.

  app.post('/v1/auth/apple', async (request) => {
    const body = parseRequest(AppleSignInBody, request.body);
    return fresh(await accounts.signInWithApple(body.identityToken, body.authorizationCode));
  });

  // Sign in with Apple on Android (Apple's web flow, `response_mode=form_post`):
  // Apple posts the result here and the browser is sent on to the app, which
  // then signs in with `POST /v1/auth/apple`. Form bodies are accepted on this
  // route only.
  app.register(async (scope) => {
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
      done(null, parseFormBody(body as string));
    });
    // A browser is on the other end: whatever goes wrong, it is sent back to the app.
    scope.setErrorHandler(async (_error, _request, reply) => {
      return reply.header('cache-control', 'no-store').redirect(androidAppleRedirect({ error: 'invalid_request' }), 303);
    });
    scope.post('/v1/auth/apple/android', { bodyLimit: APPLE_FORM_BODY_LIMIT }, async (request, reply) => {
      return reply.header('cache-control', 'no-store').redirect(androidAppleRedirect(request.body), 303);
    });
  });

  app.post('/v1/auth/signout', async (request, reply) => {
    await accounts.signOut(bearerToken(request.headers.authorization) ?? '');
    return reply.status(204).send();
  });

  app.get('/v1/me', async (request) => {
    const account = await accounts.authenticate(bearerToken(request.headers.authorization));
    return fresh(accounts.view(account));
  });

  app.delete('/v1/me', async (request, reply) => {
    const account = await accounts.authenticate(bearerToken(request.headers.authorization));
    await accounts.delete(account);
    return reply.status(204).send();
  });

  app.put('/v1/me/email', async (request) => {
    const account = await accounts.authenticate(bearerToken(request.headers.authorization));
    const { email } = parseRequest(ContactEmailSchema, request.body);
    return fresh(await accounts.setEmail(account, email?.trim() ?? null));
  });

  app.get('/v1/me/data', async (request) => {
    const account = await accounts.authenticate(bearerToken(request.headers.authorization));
    return fresh(accounts.synced(account));
  });

  // Push registrations. The APNs (or, on Android, FCM) token is the
  // identifier; no sign-in. Each registering request also counts against a
  // stricter per-IP limit.
  const { push } = deps;
  if (push) {
    const limit = rateLimitHook({ perMinute: deps.pushRegistrationsPerMinute ?? 0, clock });
    const limited = limit ? { onRequest: limit } : {};

    app.put('/v1/devices/:token', limited, async (request, reply) => {
      const body = parseRequest(DeviceBody, request.body);
      await push.registerDevice(deviceToken(request.params, body.platform), body);
      return reply.status(204).send();
    });

    app.delete('/v1/devices/:token', async (request, reply) => {
      const { token } = parseRequest(DeviceTokenParams, request.params);
      push.unregisterDevice(token);
      return reply.status(204).send();
    });

    // Android Live Updates: the journeys a device (by its FCM token) follows live.
    app.put('/v1/live-updates/:token', limited, async (request, reply) => {
      const { token } = parseRequest(FcmTokenParams, request.params);
      push.registerLiveUpdates(token, parseRequest(LiveUpdatesBody, request.body));
      return reply.status(204).send();
    });

    app.delete('/v1/live-updates/:token', async (request, reply) => {
      const { token } = parseRequest(FcmTokenParams, request.params);
      push.unregisterLiveUpdates(token);
      return reply.status(204).send();
    });

    app.put('/v1/live-activities/start-tokens/:token', limited, async (request, reply) => {
      const { token } = parseRequest(PushTokenParams, request.params);
      push.registerStartToken(token, parseRequest(StartTokenBody, request.body));
      return reply.status(204).send();
    });

    app.delete('/v1/live-activities/start-tokens/:token', async (request, reply) => {
      const { token } = parseRequest(PushTokenParams, request.params);
      push.unregisterStartToken(token);
      return reply.status(204).send();
    });

    app.put('/v1/live-activities/:token', limited, async (request, reply) => {
      const { token } = parseRequest(PushTokenParams, request.params);
      push.registerLiveActivity(token, parseRequest(LiveActivityBody, request.body));
      return reply.status(204).send();
    });

    app.delete('/v1/live-activities/:token', async (request, reply) => {
      const { token } = parseRequest(PushTokenParams, request.params);
      push.unregisterLiveActivity(token);
      return reply.status(204).send();
    });
  }

  // Weather (WeatherKit REST), for the Android app. Not in the `{ data, meta }`
  // envelope: it does not come from a rail provider.
  app.get('/v1/weather', async (request) => {
    const { lat, lon, hours } = parseRequest(WeatherQuery, request.query);
    if (!deps.weather?.enabled) throw new UpstreamUnavailableError('Weather is not set up on this server.');
    return deps.weather.weather(lat, lon, hours);
  });

  app.put('/v1/me/data', { bodyLimit: SYNC_BODY_LIMIT }, async (request) => {
    const account = await accounts.authenticate(bearerToken(request.headers.authorization));
    const data = parseRequest(SyncDataSchema, request.body);
    return fresh(await accounts.saveData(account, data, expectedCopy(request.headers)));
  });
}

/**
 * The backup copy a save replaces, from its conditional headers:
 * `If-Match: "<updatedAt>"` for the copy saved then, `If-None-Match: *` for
 * none saved yet. Without either (older apps), any copy is replaced.
 */
function expectedCopy(headers: Record<string, string | string[] | undefined>): { updatedAt: string | null } | undefined {
  const header = (name: string) => {
    const value = headers[name];
    return (Array.isArray(value) ? value[0] : value)?.trim();
  };
  const match = header('if-match');
  if (match && match !== '*') return { updatedAt: match.replace(/^W\//, '').replace(/^"(.*)"$/, '$1') };
  if (header('if-none-match') === '*') return { updatedAt: null };
  return undefined;
}
