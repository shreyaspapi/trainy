/**
 * Request validation. Every params/query/body object goes through one of these
 * zod schemas before a service sees it; failures become `bad_request` with a
 * plain sentence the app can show.
 */
import { z } from 'zod';
import {
  BoardTypeSchema,
  PASSPORT_MAX_PERIODS,
  PASSPORT_MAX_RECENT,
  PASSPORT_MAX_STATIONS,
  SHARE_MAX_TRIPS,
  ShareCodeSchema,
  ShareKeySchema,
  StatsRegionSchema,
  StatsWindowSchema,
} from '../domain/contract.js';
import { BadRequestError } from '../domain/errors.js';
import { isValidDate, parseIsoToMs, toIstIso } from '../domain/time.js';
import { FCM_TOKEN_PATTERN, MAX_FRIEND_TRIPS } from '../push/model.js';
import { MAX_ACTIVITIES_PER_DEVICE } from '../push/PushService.js';

/** A required string with a readable message for "missing" and "wrong type". */
const requiredString = (message: string) => z.string({ error: message });

const trainNumber = requiredString('A train number is required.').regex(/^\d{5}$/, 'The train number must be exactly 5 digits.');

const stationCode = (label: string) =>
  requiredString(`${label} is required.`)
    .trim()
    .regex(/^[A-Za-z0-9]{1,10}$/, `${label} must be 1 to 10 letters or digits.`)
    .transform((code) => code.toUpperCase());

const journeyDate = requiredString('The date must be written as YYYY-MM-DD.').refine(
  isValidDate,
  'The date must be a real calendar date written as YYYY-MM-DD.',
);

export const SearchQuery = z.object({
  q: requiredString('The search text q is required.')
    .trim()
    .min(2, 'The search text q must be at least 2 characters.')
    .max(50, 'The search text q must be at most 50 characters.'),
});

export const TrainParams = z.object({ number: trainNumber });

export const TrainQuery = z.object({
  date: journeyDate.optional(),
  /** With `date`: the station the date is the departure date at (a booking's boarding station). */
  from: stationCode('The from station').optional(),
});

export const PnrParams = z.object({
  pnr: requiredString('A PNR is required.').regex(/^\d{10}$/, 'The PNR must be exactly 10 digits.'),
});

export const StationParams = z.object({ code: stationCode('The station code') });

export const BoardQuery = z.object({
  type: BoardTypeSchema.default('departures'),
  hours: z
    .enum(['2', '4', '8'])
    .default('4')
    .transform((hours) => Number(hours) as 2 | 4 | 8),
});

/** `GET /v1/stations/stats`: defaults `3h` and `all`. */
export const StationStatsQuery = z.object({
  window: StatsWindowSchema.default('3h'),
  region: StatsRegionSchema.default('all'),
});

export const BetweenQuery = z
  .object({
    from: stationCode('The from station'),
    to: stationCode('The to station'),
    date: journeyDate.optional(),
  })
  .refine((query) => query.from !== query.to, 'The from and to stations must be different.');

const SharedTripBody = z.object(
  {
    trainNumber,
    date: journeyDate,
    fromCode: stationCode('The fromCode station'),
    toCode: stationCode('The toCode station'),
  },
  { error: 'Each trip must be an object.' },
);

/** Upper-case station code inside the passport; any case is accepted. */
const passportStation = z
  .string()
  .regex(/^[A-Za-z0-9]{1,10}$/)
  .transform((code) => code.toUpperCase());

const passportCount = z.number().int().min(0);

/**
 * The owner's passport summary, as `SharePassportSchema` in the contract but
 * accepting station codes in any case and ignoring unknown fields (like every
 * other body). Every problem in it reads "The passport is not valid."
 */
const PassportBody = z.object({
  /** Any ISO 8601 timestamp with an offset; stored with `+05:30`. */
  updatedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/)
    .refine((value) => parseIsoToMs(value) !== null)
    .transform((value) => toIstIso(parseIsoToMs(value) ?? 0)),
  firstTrip: z.string().refine(isValidDate).nullable(),
  periods: z
    .array(
      z.object({
        key: z.string().regex(/^(all|\d{4})$/),
        trips: passportCount,
        distanceKm: z.number().min(0),
        minutes: passportCount,
        stations: passportCount,
        states: passportCount,
        overnight: passportCount,
        delayedTrips: passportCount,
        delayMinutes: passportCount,
        knownDelays: passportCount,
      }),
    )
    .max(PASSPORT_MAX_PERIODS),
  stationCodes: z.array(passportStation).max(PASSPORT_MAX_STATIONS),
  recent: z
    .array(
      z.object({
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        trainNumber: z.string().regex(/^\d{5}$/),
        trainName: z.string().trim().min(1).max(60),
        fromCode: passportStation,
        toCode: passportStation,
        delayMinutes: passportCount.nullable(),
        cancelled: z.boolean(),
      }),
    )
    .max(PASSPORT_MAX_RECENT),
  /** Leave friends' leaderboards. Only `true` is kept; `false` or absent means on them. */
  hideFromLeaderboards: z
    .boolean()
    .optional()
    .transform((value) => (value === true ? (true as const) : undefined)),
});

export const ShareBody = z.object({
  name: requiredString('A name is required.')
    .trim()
    .min(1, 'A name is required.')
    .max(40, 'The name must be at most 40 characters.')
    .regex(/^[^\p{Cc}]+$/u, 'The name contains characters that are not allowed.'),
  trips: z
    .array(SharedTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trains can be shared.`),
  /** Left out: an update keeps the stored passport. `null`: it is removed. */
  passport: PassportBody.nullable().optional(),
});

/** The key returned when the share was created, required to change or delete it. */
export const ShareKeyHeaders = z.object({
  'x-share-key': requiredString('The share key is required.').pipe(ShareKeySchema),
});

const shareCodeParam = () =>
  requiredString('A share code is required.')
    .trim()
    .transform((code) => code.toUpperCase())
    .pipe(ShareCodeSchema);

export const ShareParams = z.object({ code: shareCodeParam() });

/**
 * Optional `X-Viewer-Code` and `X-Viewer-Key` on `GET /v1/shares/:code`: the
 * reader's own share code and key. Both present and well formed gives the
 * viewer; anything else is an anonymous reader, never an error.
 */
export function shareViewer(headers: Record<string, unknown>): { code: string; key: string } | undefined {
  const code = headers['x-viewer-code'];
  const key = headers['x-viewer-key'];
  if (typeof code !== 'string' || typeof key !== 'string') return undefined;
  const parsedCode = ShareCodeSchema.safeParse(code.trim().toUpperCase());
  const parsedKey = ShareKeySchema.safeParse(key.trim());
  return parsedCode.success && parsedKey.success ? { code: parsedCode.data, key: parsedKey.data } : undefined;
}

/** `/v1/shares/:code/follows/:friend`: the caller's own code, then the code they added. */
export const FollowParams = z.object({ code: shareCodeParam(), friend: shareCodeParam() });

export const AppleSignInBody = z.object({
  identityToken: requiredString('An identity token is required.')
    .min(20, 'The identity token is not valid.')
    .max(8192, 'The identity token is not valid.'),
  authorizationCode: z.string({ error: 'The authorization code must be text.' }).max(1024, 'The authorization code is too long.').optional(),
});

// Push registrations

const hexPushToken = (label: string) =>
  requiredString(`${label} is required.`)
    .regex(/^[0-9A-Fa-f]{64,200}$/, `${label} must be 64 to 200 hexadecimal characters.`)
    .transform((token) => token.toLowerCase());

/** An APNs device, Live Activity or push-to-start token, as hex. */
export const PushTokenParams = z.object({ token: hexPushToken('The push token') });

const fcmPushToken = (label: string) =>
  requiredString(`${label} is required.`).regex(FCM_TOKEN_PATTERN, `${label} must be an FCM registration token.`);

/** An Android device's FCM registration token, kept exactly as sent. */
export const FcmTokenParams = z.object({ token: fcmPushToken('The push token') });

/**
 * `/v1/devices/:token`: an APNs token (hex, any case, stored in lower case)
 * or an FCM token (case kept). Which one it must be follows the body's
 * `platform`; `DELETE` takes either.
 */
export const DeviceTokenParams = z.object({
  token: requiredString('The push token is required.')
    .regex(FCM_TOKEN_PATTERN, 'The push token is not valid.')
    .transform((token) => (/^[0-9A-Fa-f]{64,200}$/.test(token) ? token.toLowerCase() : token)),
});

/** The `:token` of `PUT /v1/devices/:token` for the body's platform. */
export function deviceToken(params: unknown, platform: 'ios' | 'android'): string {
  return platform === 'android' ? parseRequest(FcmTokenParams, params).token : parseRequest(PushTokenParams, params).token;
}

const apnsEnvironment = z.enum(['sandbox', 'production'], { error: 'The environment must be sandbox or production.' });

const preference = (name: string) => z.boolean({ error: `The ${name} preference must be true or false.` });

const PushTripBody = SharedTripBody.extend({
  pnr: z
    .string({ error: 'The PNR must be 10 digits or null.' })
    .regex(/^\d{10}$/, 'The PNR must be 10 digits or null.')
    .nullable()
    .default(null),
  /** Accept the field sent by older clients. Only the device preference controls alerts. */
  platform: z.boolean({ error: 'The trip platform setting must be true or false.' }).optional(),
});

/** A friend's train to alert about. */
const FriendTripBody = SharedTripBody.extend({
  name: requiredString("The friend's name is required.")
    .trim()
    .min(1, "The friend's name is required.")
    .max(40, "The friend's name must be at most 40 characters.")
    .regex(/^[^\p{Cc}]+$/u, "The friend's name contains characters that are not allowed."),
  friendID: requiredString('The friendID is required.')
    .min(1, 'The friendID is required.')
    .max(64, 'The friendID must be at most 64 characters.')
    .regex(/^[^\p{Cc}]+$/u, 'The friendID contains characters that are not allowed.'),
  level: z.enum(['arrived', 'basics', 'everything'], { error: 'The friend alert level must be arrived, basics or everything.' }),
});

const pushPlatform = z.enum(['ios', 'android'], { error: 'The platform must be ios or android.' });

export const DeviceBody = z.object({
  /** Added December 2026; left out it is `ios`. */
  platform: pushPlatform.default('ios'),
  /** Required on iOS; ignored on Android. */
  environment: apnsEnvironment.optional(),
  prefs: z.object(
    {
      platform: preference('platform'),
      delays: preference('delays'),
      chart: preference('chart'),
      arrival: preference('arrival'),
      /** Added December 2026; older app versions leave it out. */
      journey: preference('journey').default(false),
    },
    { error: 'The prefs must be an object.' },
  ),
  trips: z
    .array(PushTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trips can be registered.`),
  /** Added December 2026; older app versions leave it out. */
  friendTrips: z
    .array(FriendTripBody, { error: 'The friendTrips must be a list.' })
    .max(MAX_FRIEND_TRIPS, `At most ${MAX_FRIEND_TRIPS} friend trips can be registered.`)
    .default([]),
})
  .superRefine((body, context) => {
    if (body.platform === 'ios' && body.environment === undefined) {
      context.addIssue({ code: 'custom', path: ['environment'], message: 'The environment must be sandbox or production.' });
    }
  })
  .transform((body) => ({ ...body, environment: body.environment ?? ('production' as const) }));

/** `PUT /v1/live-updates/:token`: the journeys an Android device follows live. */
export const LiveUpdatesBody = z.object({
  trips: z
    .array(SharedTripBody, { error: 'The trips must be a list.' })
    .max(MAX_ACTIVITIES_PER_DEVICE, `At most ${MAX_ACTIVITIES_PER_DEVICE} trips can be followed live.`),
});

/** The phone's own device token, registered with `PUT /v1/devices/:token`. */
const phoneToken = hexPushToken('The deviceToken');

export const LiveActivityBody = SharedTripBody.extend({ environment: apnsEnvironment, deviceToken: phoneToken });

export const StartTokenBody = z.object({
  environment: apnsEnvironment,
  deviceToken: phoneToken,
  trips: z
    .array(SharedTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trips can be registered.`),
});

const coordinate = (name: string, limit: number) =>
  requiredString(`The ${name} is required.`)
    .trim()
    .regex(/^-?\d{1,3}(\.\d+)?$/, `The ${name} must be a number.`)
    .transform(Number)
    .pipe(
      z
        .number()
        .min(-limit, `The ${name} must be between -${limit} and ${limit}.`)
        .max(limit, `The ${name} must be between -${limit} and ${limit}.`),
    );

/** `GET /v1/weather?lat=&lon=&hours=`: `hours` defaults to `true`. */
export const WeatherQuery = z.object({
  lat: coordinate('lat', 90),
  lon: coordinate('lon', 180),
  hours: z
    .enum(['true', 'false'], { error: 'The hours must be true or false.' })
    .default('true')
    .transform((value) => value === 'true'),
});

/** `Authorization: Bearer <token>` → the token, or `undefined` when missing or malformed. */
export function bearerToken(header: unknown): string | undefined {
  if (typeof header !== 'string') return undefined;
  return /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header.trim())?.[1];
}

const FIELD_MESSAGES: Record<string, string> = {
  type: 'The type must be departures or arrivals.',
  hours: 'The hours must be 2, 4 or 8.',
  code: 'The share code must be 6 characters.',
  'x-share-key': 'The share key is not valid.',
  passport: 'The passport is not valid.',
  window: 'The window must be 3h or today.',
  region: 'The region must be all, north, west, south, east, central or northeast.',
};

/** Parses `input` with `schema` or throws `BadRequestError` carrying the first problem as a sentence. */
export function parseRequest<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path[0];
  // Our own messages end in a full stop; zod's built-in ones ("Invalid option: ...") do not.
  const message =
    issue && issue.message.endsWith('.')
      ? issue.message
      : ((typeof field === 'string' ? FIELD_MESSAGES[field] : undefined) ?? 'The request is not valid.');
  throw new BadRequestError(message);
}
