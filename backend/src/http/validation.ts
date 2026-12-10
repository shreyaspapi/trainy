/**
 * Request validation. Every params/query/body object goes through one of these
 * zod schemas before a service sees it; failures become `bad_request` with a
 * plain sentence the app can show.
 */
import { z } from 'zod';
import { BoardTypeSchema, SHARE_MAX_TRIPS, ShareCodeSchema, ShareKeySchema } from '../domain/contract.js';
import { BadRequestError } from '../domain/errors.js';
import { isValidDate } from '../domain/time.js';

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

export const ShareBody = z.object({
  name: requiredString('A name is required.')
    .trim()
    .min(1, 'A name is required.')
    .max(40, 'The name must be at most 40 characters.')
    .regex(/^[^\p{Cc}]+$/u, 'The name contains characters that are not allowed.'),
  trips: z
    .array(SharedTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trains can be shared.`),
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

const apnsEnvironment = z.enum(['sandbox', 'production'], { error: 'The environment must be sandbox or production.' });

const preference = (name: string) => z.boolean({ error: `The ${name} preference must be true or false.` });

const PushTripBody = SharedTripBody.extend({
  pnr: z
    .string({ error: 'The PNR must be 10 digits or null.' })
    .regex(/^\d{10}$/, 'The PNR must be 10 digits or null.')
    .nullable()
    .default(null),
  /** Platform alerts unlocked for this trip; left out, it follows `prefs.platform`. */
  platform: z.boolean({ error: 'The trip platform setting must be true or false.' }).optional(),
});

export const DeviceBody = z.object({
  environment: apnsEnvironment,
  prefs: z.object(
    {
      platform: preference('platform'),
      delays: preference('delays'),
      chart: preference('chart'),
      arrival: preference('arrival'),
    },
    { error: 'The prefs must be an object.' },
  ),
  trips: z
    .array(PushTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trips can be registered.`),
});

/** The phone's own device token, registered with `PUT /v1/devices/:token`. */
const deviceToken = hexPushToken('The deviceToken');

export const LiveActivityBody = SharedTripBody.extend({ environment: apnsEnvironment, deviceToken });

export const StartTokenBody = z.object({
  environment: apnsEnvironment,
  deviceToken,
  trips: z
    .array(SharedTripBody, { error: 'The trips must be a list.' })
    .max(SHARE_MAX_TRIPS, `At most ${SHARE_MAX_TRIPS} trips can be registered.`),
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
