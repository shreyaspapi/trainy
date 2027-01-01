/**
 * The Trainy HTTP contract, expressed as zod schemas. The iOS app is written
 * against exactly these shapes: change a name here and the app breaks.
 *
 * Objects are strict, so the contract test fails when a response grows a field
 * that is not declared here. Unknown values are `null`, never omitted.
 */
import { z } from 'zod';

const isoTimestamp = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/, 'must be ISO 8601 with +05:30');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const stationCode = z.string().regex(/^[A-Z0-9]{1,10}$/, 'must be an upper-case station code');
const trainNumber = z.string().regex(/^\d{5}$/, 'must be 5 digits');
const minutes = z.number().int();

/** `irctcdev` was added in December 2026; the app decodes `source` as a free string. */
export const ProviderNameSchema = z.enum(['irctcdev', 'railradar', 'sample']);
export type ProviderName = z.infer<typeof ProviderNameSchema>;

export const MetaSchema = z.strictObject({
  source: ProviderNameSchema,
  fetchedAt: isoTimestamp,
  /**
   * When the real reading behind the data was taken. For a train with live
   * data, the live reading (which may be minutes old and projected to now);
   * otherwise the same as `fetchedAt`. Added in December 2026.
   */
  readingAt: isoTimestamp,
  cached: z.boolean(),
  stale: z.boolean(),
});
export type Meta = z.infer<typeof MetaSchema>;

export const envelopeOf = <T extends z.ZodType>(data: T) => z.strictObject({ data, meta: MetaSchema });

/**
 * `unauthorized` was added in December 2026 with accounts; `conflict` in
 * January 2027, for a backup saved over a copy another phone had changed.
 */
export const ErrorCodeSchema = z.enum([
  'bad_request',
  'unauthorized',
  'not_found',
  'not_running',
  'conflict',
  'rate_limited',
  'upstream_unavailable',
  'internal',
]);
export const ErrorEnvelopeSchema = z.strictObject({
  error: z.strictObject({ code: ErrorCodeSchema, message: z.string().min(1) }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

const BudgetSchema = z.strictObject({ used: z.number().int().min(0), limit: z.number().int().min(0) });

export const CircuitStateSchema = z.enum(['closed', 'open', 'half_open']);

export const HealthSchema = z.strictObject({
  status: z.literal('ok'),
  /** The first provider in the default order. */
  provider: ProviderNameSchema,
  /** That provider's budget. */
  budget: BudgetSchema,
  /** Every provider in the default order. `budget` is `null` for one without a quota (sample). */
  providers: z.array(
    z.strictObject({ name: ProviderNameSchema, budget: BudgetSchema.nullable(), circuit: CircuitStateSchema }),
  ),
});
export type Health = z.infer<typeof HealthSchema>;

export const StationRefSchema = z.strictObject({ code: stationCode, name: z.string().min(1) });
export type StationRef = z.infer<typeof StationRefSchema>;

// 2. GET /v1/trains/search
export const TrainSummarySchema = z.strictObject({ number: z.string().min(1), name: z.string().min(1) });
export type TrainSummary = z.infer<typeof TrainSummarySchema>;
export const TrainSearchSchema = z.array(TrainSummarySchema);

// 3. GET /v1/stations/search
export const StationSearchSchema = z.array(StationRefSchema);

// 4. GET /v1/trains/:number
export const StopStatusSchema = z.enum(['departed', 'next', 'upcoming']);
export type StopStatus = z.infer<typeof StopStatusSchema>;

export const PassingStatusSchema = z.enum(['passed', 'next', 'upcoming']);
export type PassingStatus = z.infer<typeof PassingStatusSchema>;

/**
 * A station the train runs through without stopping. Times are estimates:
 * interpolated by distance between the departure from the stop before and the
 * arrival at the stop after. Added in December 2026.
 */
export const PassingStationSchema = z.strictObject({
  code: stationCode,
  name: z.string().min(1),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  distanceKm: z.number(),
  scheduledPass: isoTimestamp.nullable(),
  expectedPass: isoTimestamp.nullable(),
  status: PassingStatusSchema,
});
export type PassingStation = z.infer<typeof PassingStationSchema>;

export const TrainStopSchema = z.strictObject({
  code: stationCode,
  name: z.string().min(1),
  /** `null` only when the provider has no coordinates for the station. */
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  /** `null` only when the provider does not report distances. */
  distanceKm: z.number().nullable(),
  day: z.number().int().min(1),
  scheduledArrival: isoTimestamp.nullable(),
  scheduledDeparture: isoTimestamp.nullable(),
  expectedArrival: isoTimestamp.nullable(),
  expectedDeparture: isoTimestamp.nullable(),
  delayMinutes: minutes,
  platform: z.string().nullable(),
  status: StopStatusSchema,
  /**
   * Stations between this stop and the next where the train does not stop, in
   * running order; `[]` when there are none or the provider does not list them
   * (always `[]` on the last stop). Added in December 2026.
   */
  passing: z.array(PassingStationSchema),
});
export type TrainStop = z.infer<typeof TrainStopSchema>;

export const LiveStateSchema = z.enum(['running', 'not_started', 'arrived', 'cancelled']);
export type LiveState = z.infer<typeof LiveStateSchema>;

export const TrainLiveSchema = z.strictObject({
  status: LiveStateSchema,
  /** `null` only when neither the provider nor the timetable can place the train. */
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  speedKmh: z.number().nullable(),
  delayMinutes: minutes,
  lastStationCode: stationCode,
  nextStationCode: stationCode,
  description: z.string(),
  updatedAt: isoTimestamp,
  /**
   * True when the progress or position is estimated from the last reading
   * (projected to now) rather than reported. Added in December 2026.
   */
  estimated: z.boolean(),
});
export type TrainLive = z.infer<typeof TrainLiveSchema>;

/** `[lon, lat]`, GeoJSON order. */
export const LonLatSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export type LonLat = z.infer<typeof LonLatSchema>;

export const TrainSchema = z.strictObject({
  number: z.string().min(1),
  name: z.string().min(1),
  date: isoDate,
  from: StationRefSchema,
  to: StationRefSchema,
  distanceKm: z.number().nullable(),
  durationMinutes: minutes,
  stops: z.array(TrainStopSchema).min(2),
  route: z.array(LonLatSchema),
  live: TrainLiveSchema.nullable(),
  formation: z.array(z.string().min(1)),
});
export type Train = z.infer<typeof TrainSchema>;

/** Only the public run and its latest position, without a user's journey segment. */
export const RunningTrainSchema = TrainSchema.pick({ number: true, name: true, date: true }).extend({
  live: TrainLiveSchema.extend({ status: z.literal('running'), lat: z.number(), lon: z.number() }),
});
export type RunningTrain = z.infer<typeof RunningTrainSchema>;

// 5. GET /v1/pnr/:pnr
export const PnrPassengerSchema = z.strictObject({
  index: z.number().int().min(1),
  bookingStatus: z.string().min(1),
  currentStatus: z.string().min(1),
  coach: z.string().nullable(),
  berth: z.number().int().nullable(),
  berthType: z.string().nullable(),
  confirmed: z.boolean(),
});
export type PnrPassenger = z.infer<typeof PnrPassengerSchema>;

export const PnrStatusSchema = z.strictObject({
  pnr: z.string().regex(/^\d{10}$/),
  trainNumber: z.string().min(1),
  trainName: z.string().min(1),
  date: isoDate,
  from: StationRefSchema,
  to: StationRefSchema,
  boarding: StationRefSchema,
  classCode: z.string().min(1),
  className: z.string().min(1),
  chartPrepared: z.boolean(),
  fare: z.number().nullable(),
  passengers: z.array(PnrPassengerSchema),
  confirmationChance: z.number().min(0).max(1).nullable(),
});
export type PnrStatus = z.infer<typeof PnrStatusSchema>;

// 6. GET /v1/stations/:code/board
export const BoardTypeSchema = z.enum(['departures', 'arrivals']);
export type BoardType = z.infer<typeof BoardTypeSchema>;
export const BoardHoursSchema = z.union([z.literal(2), z.literal(4), z.literal(8)]);
export type BoardHours = z.infer<typeof BoardHoursSchema>;

export const BoardRowStatusSchema = z.enum(['on_time', 'late', 'boarding', 'arrived', 'departed', 'cancelled']);
export type BoardRowStatus = z.infer<typeof BoardRowStatusSchema>;

export const BoardRowSchema = z.strictObject({
  trainNumber: z.string().min(1),
  trainName: z.string().min(1),
  scheduledTime: isoTimestamp,
  expectedTime: isoTimestamp.nullable(),
  delayMinutes: minutes.nullable(),
  platform: z.string().nullable(),
  origin: StationRefSchema,
  destination: StationRefSchema,
  status: BoardRowStatusSchema,
});
export type BoardRow = z.infer<typeof BoardRowSchema>;

export const StationBoardSchema = z.strictObject({ station: StationRefSchema, rows: z.array(BoardRowSchema) });
export type StationBoard = z.infer<typeof StationBoardSchema>;

// 7. GET /v1/trains/between
export const ClassAvailabilitySchema = z.strictObject({
  code: z.string().min(1),
  status: z.string().nullable(),
  fare: z.number().nullable(),
});
export type ClassAvailability = z.infer<typeof ClassAvailabilitySchema>;

export const TrainBetweenSchema = z.strictObject({
  number: z.string().min(1),
  name: z.string().min(1),
  /** The day this run left its origin: the date to follow it by. Earlier than `departure` for a train that reaches `from` on day 2 or later. */
  startDate: isoDate,
  departure: isoTimestamp,
  arrival: isoTimestamp,
  durationMinutes: minutes,
  averageDelayMinutes: minutes.nullable(),
  classes: z.array(ClassAvailabilitySchema),
});
export type TrainBetween = z.infer<typeof TrainBetweenSchema>;
export const TrainsBetweenSchema = z.array(TrainBetweenSchema);

// 8. GET /v1/trains/:number/punctuality
export const DisruptionSchema = z.strictObject({ title: z.string().min(1), detail: z.string() });
export type Disruption = z.infer<typeof DisruptionSchema>;

export const PunctualitySchema = z.strictObject({
  averageDelayMinutes: minutes,
  onTimePercent: z.number().min(0).max(100).nullable(),
  stations: z.array(z.strictObject({ code: stationCode, name: z.string().min(1), averageDelayMinutes: minutes })),
  recentRuns: z.array(z.strictObject({ date: isoDate, delayMinutes: minutes })),
  disruptions: z.array(DisruptionSchema),
});
export type Punctuality = z.infer<typeof PunctualitySchema>;

// 8b. GET /v1/stations/stats, added in December 2026

/** `3h`: the last three hours; `today`: since 00:00 IST. */
export const StatsWindowSchema = z.enum(['3h', 'today']);
export type StatsWindow = z.infer<typeof StatsWindowSchema>;

export const StationRegionSchema = z.enum(['north', 'west', 'south', 'east', 'central', 'northeast']);
export type StationRegion = z.infer<typeof StationRegionSchema>;
export const StatsRegionSchema = z.enum(['all', ...StationRegionSchema.options]);
export type StatsRegion = z.infer<typeof StatsRegionSchema>;

export const StationSeveritySchema = z.enum(['good', 'minor', 'major']);
export type StationSeverity = z.infer<typeof StationSeveritySchema>;

/** Departures or arrivals at one station in the window. Delays and on-time share count trains that ran; cancelled ones only count in `cancelledPercent`. */
export const DelaySummarySchema = z.strictObject({
  count: z.number().int().min(1),
  /** Share of trains that ran within 15 min of time, 0 to 100 (0 when none ran). */
  onTimePercent: z.number().int().min(0).max(100),
  /** Average delay of trains that ran; early counts as 0 (0 when none ran). */
  averageDelayMinutes: z.number().int().min(0),
  cancelledPercent: z.number().int().min(0).max(100),
});
export type DelaySummary = z.infer<typeof DelaySummarySchema>;

export const StationDelaySchema = z.strictObject({
  code: stationCode,
  name: z.string().min(1),
  /** `null` when neither the built-in table nor the station's coordinates place it. */
  region: StationRegionSchema.nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  departures: DelaySummarySchema.nullable(),
  arrivals: DelaySummarySchema.nullable(),
  severity: StationSeveritySchema,
});
export type StationDelay = z.infer<typeof StationDelaySchema>;

export const StationStatsSchema = z.strictObject({
  window: StatsWindowSchema,
  region: StatsRegionSchema,
  generatedAt: isoTimestamp,
  stations: z.array(StationDelaySchema),
});
export type StationStats = z.infer<typeof StationStatsSchema>;

// 9. Shares
export const SHARE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const SHARE_CODE_LENGTH = 6;
export const ShareCodeSchema = z.string().regex(/^[2-9A-HJ-NP-Z]{6}$/, 'must be a 6-character share code');

/** At most this many trains in one share. */
export const SHARE_MAX_TRIPS = 20;
/** 32 random bytes, base64url without padding. */
export const ShareKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'must be a share key');

export const SharedTripSchema = z.strictObject({
  trainNumber,
  date: isoDate,
  fromCode: stationCode,
  toCode: stationCode,
});
export type SharedTrip = z.infer<typeof SharedTripSchema>;

/** At most this many periods (all-time plus calendar years) in a passport. */
export const PASSPORT_MAX_PERIODS = 30;
/** At most this many station codes in a passport. */
export const PASSPORT_MAX_STATIONS = 1000;
/** At most this many recent journeys in a passport. */
export const PASSPORT_MAX_RECENT = 12;

const count = z.number().int().min(0);

/** Travel totals for one period: `all` (all time) or a calendar year such as `2026`. */
export const PassportPeriodSchema = z.strictObject({
  key: z.string().regex(/^(all|\d{4})$/, 'must be all or a year'),
  trips: count,
  distanceKm: z.number().min(0),
  minutes: count,
  stations: count,
  states: count,
  overnight: count,
  delayedTrips: count,
  delayMinutes: count,
  knownDelays: count,
});
export type PassportPeriod = z.infer<typeof PassportPeriodSchema>;

/** One finished journey, to the month. */
export const PassportJourneySchema = z.strictObject({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'must be YYYY-MM'),
  trainNumber,
  trainName: z.string().min(1).max(60),
  fromCode: stationCode,
  toCode: stationCode,
  delayMinutes: count.nullable(),
  cancelled: z.boolean(),
});
export type PassportJourney = z.infer<typeof PassportJourneySchema>;

/**
 * A summary of the owner's travel passport, worked out and uploaded by their
 * phone. The server only stores it and shows it to friends who prove who they
 * are (see `GET /v1/shares/:code`). Added in December 2026.
 */
export const SharePassportSchema = z.strictObject({
  updatedAt: isoTimestamp,
  firstTrip: isoDate.nullable(),
  periods: z.array(PassportPeriodSchema).max(PASSPORT_MAX_PERIODS),
  stationCodes: z.array(stationCode).max(PASSPORT_MAX_STATIONS),
  recent: z.array(PassportJourneySchema).max(PASSPORT_MAX_RECENT),
  /** The owner left friends' leaderboards (Passport Sharing). Sent only when true. Added in December 2026. */
  hideFromLeaderboards: z.literal(true).optional(),
});
export type SharePassport = z.infer<typeof SharePassportSchema>;

/**
 * One traveller's share: a first name and the trains they show their friends
 * (in the app, every saved train that has a PNR). A friend keeps the code and
 * sees new trains as the owner adds them. Trips more than three days past
 * their date are left out. Changed in December 2026: a share used to hold a
 * single train.
 *
 * `passport` (added in December 2026) is `null` unless the reader proved they
 * are a friend the owner has not hidden, or the owner (see `ShareService.get`).
 */
export const ShareSchema = z.strictObject({
  code: ShareCodeSchema,
  name: z.string().min(1).max(40),
  trips: z.array(SharedTripSchema).max(SHARE_MAX_TRIPS),
  createdAt: isoTimestamp,
  updatedAt: isoTimestamp,
  passport: SharePassportSchema.nullable(),
});
export type Share = z.infer<typeof ShareSchema>;

/** The answer to creating a share: the share plus the key that changes or deletes it. Sent only once. */
export const CreatedShareSchema = z.strictObject({ ...ShareSchema.shape, key: ShareKeySchema });
export type CreatedShare = z.infer<typeof CreatedShareSchema>;

/** At most this many followers are remembered on one share; the oldest go first. */
export const SHARE_MAX_FOLLOWERS = 200;

/**
 * What is kept on disk: the key itself is never stored, only its SHA-256.
 * `followers` holds the codes of people who added this code, so the owner's
 * phone can add them back (friendship goes both ways). Only the owner reads it.
 * `passport` is left out until the owner's phone uploads one. `hidden` holds
 * the codes of friends the owner hides their trains and passport from.
 */
export const StoredShareSchema = z.strictObject({
  ...ShareSchema.shape,
  keyHash: z.string().regex(/^[0-9a-f]{64}$/),
  followers: z.array(ShareCodeSchema).max(SHARE_MAX_FOLLOWERS).optional(),
  passport: SharePassportSchema.optional(),
  hidden: z.array(ShareCodeSchema).max(SHARE_MAX_FOLLOWERS).optional(),
});
export type StoredShare = z.infer<typeof StoredShareSchema>;

/** The answer to an owner asking who added their code. */
export const ShareFollowersSchema = z.strictObject({ followers: z.array(ShareCodeSchema) });
export type ShareFollowers = z.infer<typeof ShareFollowersSchema>;

/** The answer to an owner asking which friends they hide from. Added in December 2026. */
export const ShareHiddenSchema = z.strictObject({ hidden: z.array(ShareCodeSchema) });
export type ShareHidden = z.infer<typeof ShareHiddenSchema>;

// 10. Accounts (Sign in with Apple), added in December 2026.

/** An account holds no email and no name of its own: the name lives in the synced data. */
export const AccountSchema = z.strictObject({
  id: z.uuid(),
  createdAt: isoTimestamp,
  /**
   * The email Trainy may use to answer the user's support requests, or `null`.
   * Added January 2027; never shown to friends or used for anything else.
   */
  email: z.string().nullable(),
});

/** `PUT /v1/me/email`: the support email typed in the app; `null` removes it. */
export const ContactEmailSchema = z.strictObject({
  email: z.email().max(254).nullable(),
});
export type Account = z.infer<typeof AccountSchema>;

/** The answer to signing in. `token` goes in `Authorization: Bearer` from then on. */
export const SessionSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  account: AccountSchema,
  /** True when this sign-in created the account. */
  isNew: z.boolean(),
});
export type Session = z.infer<typeof SessionSchema>;

export const SYNC_LIMITS = { trips: 200, friends: 200, pastTrips: 3000 } as const;

/**
 * Everything the app keeps for a signed-in user, so it follows them to a new
 * phone. Replaced whole on every save (the app merges before saving).
 */
export const SyncDataSchema = z.strictObject({
  name: z.string().max(40),
  savedTrips: z
    .array(z.strictObject({ trainNumber, date: isoDate, pnr: z.string().regex(/^\d{10}$/).nullable() }))
    .max(SYNC_LIMITS.trips),
  friendCodes: z.array(ShareCodeSchema).max(SYNC_LIMITS.friends),
  friendTrains: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(40),
        trainNumber,
        date: isoDate,
        fromCode: stationCode,
        toCode: stationCode,
      }),
    )
    .max(SYNC_LIMITS.friends),
  /** Finished journeys, in the app's own format; the server only stores them. */
  pastTrips: z.array(z.record(z.string(), z.unknown())).max(SYNC_LIMITS.pastTrips),
  myShare: z.strictObject({ code: ShareCodeSchema, key: ShareKeySchema }).nullable(),
});
export type SyncData = z.infer<typeof SyncDataSchema>;

export const SyncedSchema = z.strictObject({
  /** `null` until the first save. */
  data: SyncDataSchema.nullable(),
  updatedAt: isoTimestamp.nullable(),
});
export type Synced = z.infer<typeof SyncedSchema>;

/**
 * `GET /v1/weather` (for the Android app; added December 2026). Not wrapped
 * in the `{ data, meta }` envelope: it does not come from a rail provider.
 * `hours` is `[]` with `hours=false`.
 */
export const WeatherSchema = z.strictObject({
  current: z.strictObject({
    celsius: z.number(),
    conditionCode: z.string().min(1),
    condition: z.string().min(1),
    /** mm/h. */
    precipitationIntensity: z.number().min(0),
  }),
  hours: z.array(
    z.strictObject({
      date: isoTimestamp,
      celsius: z.number(),
      conditionCode: z.string().min(1),
      condition: z.string().min(1),
      precipitationChance: z.number().min(0).max(1),
    }),
  ),
  attribution: z.strictObject({
    serviceName: z.literal('Apple Weather'),
    legalPageURL: z.literal('https://developer.apple.com/weatherkit/data-source-attribution/'),
  }),
});
export type WeatherResponse = z.infer<typeof WeatherSchema>;
