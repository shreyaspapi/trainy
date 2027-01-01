/**
 * Push notifications and Live Activity updates: what is stored per device and
 * per Live Activity, and the content state sent to the Lock Screen.
 *
 * A device registration holds the APNs token, the user's alert preferences,
 * their upcoming trips (with a PNR when they gave one) and their friends'
 * trains they want alerts about. Each trip carries what has already been sent
 * for it, so an alert is never sent twice, also across restarts.
 *
 * Fields added later have defaults, so records written before them still load.
 */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stationCode = z.string().regex(/^[A-Z0-9]{1,10}$/);

export const ApnsEnvironmentSchema = z.enum(['sandbox', 'production']);
export type ApnsEnvironment = z.infer<typeof ApnsEnvironmentSchema>;

/** Where a device's pushes go: APNs (`ios`) or Firebase Cloud Messaging (`android`). */
export const PushPlatformSchema = z.enum(['ios', 'android']);
export type PushPlatform = z.infer<typeof PushPlatformSchema>;

export const PushPrefsSchema = z.strictObject({
  platform: z.boolean(),
  delays: z.boolean(),
  chart: z.boolean(),
  arrival: z.boolean(),
  /** "Along the way": leaving the boarding station, and the destination being the next stop. Added December 2026. */
  journey: z.boolean().default(false),
});
export type PushPrefs = z.infer<typeof PushPrefsSchema>;
/** Preferences as the app sends them; `journey` may be left out by older versions. */
export type PushPrefsInput = z.input<typeof PushPrefsSchema>;

/** One journey: a train run (`date` is the start date at the train's origin) and the user's own stations. */
export const PushTripSchema = z.strictObject({
  trainNumber: z.string().regex(/^\d{5}$/),
  date: isoDate,
  fromCode: stationCode,
  toCode: stationCode,
});
export type PushTrip = z.infer<typeof PushTripSchema>;

/**
 * What has been sent for one trip of one device. A friend's trip uses the
 * same record: `arrival` is then the "has arrived" alert and `approaching`
 * the one about an hour before.
 */
export const NotifiedSchema = z.strictObject({
  /** Platform last announced at `fromCode` / `toCode`. */
  platformFrom: z.string().nullable(),
  platformTo: z.string().nullable(),
  /** Delay (minutes) of the last delay alert; 0 until the first one. */
  delay: z.number().int(),
  cancelled: z.boolean(),
  chart: z.boolean(),
  arrival: z.boolean(),
  /** The journey reached `toCode` or the train was cancelled: nothing more to watch. */
  done: z.boolean(),
  /** The "approaching" alert went out (own trips: about 30 min before arrival; friends: about 60). Added December 2026. */
  approaching: z.boolean().default(false),
  /** The train left `fromCode` and that was announced (or was too long ago to announce). Added December 2026. */
  departed: z.boolean().default(false),
  /** "Next stop" for `toCode` was announced (or is not worth announcing). Added December 2026. */
  nextStop: z.boolean().default(false),
});
export type Notified = z.infer<typeof NotifiedSchema>;

export const freshNotified = (): Notified => ({
  platformFrom: null,
  platformTo: null,
  delay: 0,
  cancelled: false,
  chart: false,
  arrival: false,
  done: false,
  approaching: false,
  departed: false,
  nextStop: false,
});

export const StoredDeviceTripSchema = PushTripSchema.extend({
  pnr: z.string().regex(/^\d{10}$/).nullable(),
  notified: NotifiedSchema,
}).strip(); // Discard the per-trip platform flag persisted by older servers.
export type StoredDeviceTrip = z.infer<typeof StoredDeviceTripSchema>;

/**
 * How much a user hears about a friend's train:
 * - `arrived`: only that it reached the friend's `toCode`;
 * - `basics`: also a cancellation, a delay of 30 min (and each further 30),
 *   leaving the friend's `fromCode` and about an hour before arrival;
 * - `everything`: also every delay change an own trip's delay alert would
 *   announce, and the platform at the friend's `toCode` (for a pickup).
 */
export const FriendAlertLevelSchema = z.enum(['arrived', 'basics', 'everything']);
export type FriendAlertLevel = z.infer<typeof FriendAlertLevelSchema>;

/** At most this many friends' trips per device. */
export const MAX_FRIEND_TRIPS = 20;

/** A friend's journey the device wants alerts about. Tracked apart from the user's own trips, even on the same train. */
export const StoredFriendTripSchema = PushTripSchema.extend({
  /** The friend's first name, as shown in the alert. */
  name: z.string().min(1).max(40),
  /** The app's own identifier of the friend (sent back in the alert payload). */
  friendID: z.string().min(1).max(64),
  level: FriendAlertLevelSchema,
  notified: NotifiedSchema,
});
export type StoredFriendTrip = z.infer<typeof StoredFriendTripSchema>;

const hexToken = z.string().regex(/^[0-9a-f]{64,200}$/);
/** An FCM registration token, as Firebase gave it (case matters). */
export const FCM_TOKEN_PATTERN = /^[A-Za-z0-9_:-]{32,512}$/;
const fcmToken = z.string().regex(FCM_TOKEN_PATTERN);

export const StoredDeviceSchema = z.strictObject({
  /** APNs token (hex, lower case) or, on Android, the FCM registration token. */
  token: z.union([hexToken, fcmToken]),
  /** Added December 2026: records stored before are iOS. */
  platform: PushPlatformSchema.default('ios'),
  /** APNs environment; always `production` on Android, where it means nothing. */
  environment: ApnsEnvironmentSchema,
  prefs: PushPrefsSchema,
  trips: z.array(StoredDeviceTripSchema),
  /** Friends' trains to alert about. Added December 2026. */
  friendTrips: z.array(StoredFriendTripSchema).default([]),
  /**
   * APNs accepted a silent push to this token in this environment. Only
   * validated devices (and the Live Activities tied to them) are watched.
   */
  validated: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StoredDevice = z.infer<typeof StoredDeviceSchema>;

/** The Live Activity's `ContentState`, exactly as the app decodes it. Times are unix seconds. */
export const ContentStateSchema = z.strictObject({
  status: z.enum(['upcoming', 'running', 'arrived', 'cancelled']),
  delayMinutes: z.number().int(),
  nextStopName: z.string().nullable(),
  nextStopArrival: z.number().nullable(),
  destinationArrival: z.number(),
  platform: z.string().nullable(),
  progress: z.number().min(0).max(1),
  updatedAt: z.number(),
  /** Newer, for the Lock Screen's two ends. Defaults keep older stored states valid. */
  originDeparture: z.number().nullable().default(null),
  originDelayMinutes: z.number().int().nullable().default(null),
  destinationDelayMinutes: z.number().int().nullable().default(null),
});
export type ContentState = z.infer<typeof ContentStateSchema>;

export const StoredLiveActivitySchema = PushTripSchema.extend({
  token: hexToken,
  environment: ApnsEnvironmentSchema,
  /** The device registration it belongs to; it is watched only while that device is validated. */
  deviceToken: hexToken.nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The last content sent, with the epoch ms of the reading behind it. */
  lastSent: z.strictObject({ readingAt: z.number(), state: ContentStateSchema }).nullable(),
});
export type StoredLiveActivity = z.infer<typeof StoredLiveActivitySchema>;

/**
 * Android's Live Updates: the app shows an ongoing notification it draws
 * itself, fed by FCM data messages carrying the same content state as a Live
 * Activity update. One record per device (its FCM token), with the journeys
 * it follows live.
 */
export const StoredLiveUpdatesSchema = z.strictObject({
  token: fcmToken,
  trips: z.array(PushTripSchema.extend({ lastSent: z.strictObject({ readingAt: z.number(), state: ContentStateSchema }).nullable() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StoredLiveUpdates = z.infer<typeof StoredLiveUpdatesSchema>;

/** A trip whose Live Activity the server starts by push, about 3 hours before departure. */
export const StartTripSchema = PushTripSchema.extend({
  /** The start push went out (or can never go out): never sent again. */
  started: z.boolean(),
});
export type StartTrip = z.infer<typeof StartTripSchema>;

/** A push-to-start token (`Activity.pushToStartTokenUpdates`) with the trips to start. */
export const StoredStartTokenSchema = z.strictObject({
  token: hexToken,
  environment: ApnsEnvironmentSchema,
  /** The device registration it belongs to; nothing is started unless that device is validated. */
  deviceToken: hexToken,
  trips: z.array(StartTripSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StoredStartToken = z.infer<typeof StoredStartTokenSchema>;

/**
 * The Live Activity's static attributes, exactly as the app's
 * `TrainActivityAttributes` decodes them (its synthesized `Codable` keys).
 */
export interface ActivityAttributes {
  trainNumber: string;
  trainName: string;
  date: string;
  fromCode: string;
  toCode: string;
  fromName: string;
  toName: string;
}

/** The Swift type name a push-to-start payload names in `attributes-type`. */
export const ACTIVITY_ATTRIBUTES_TYPE = 'TrainActivityAttributes';

/** Identity of a trip within a registration. */
export const tripKey = (trip: PushTrip): string => `${trip.trainNumber}|${trip.date}|${trip.fromCode}|${trip.toCode}`;

/** Identity of a friend's trip within a registration: the same journey for two friends is two trips. */
export const friendTripKey = (trip: PushTrip & { friendID: string }): string => `${trip.friendID}|${tripKey(trip)}`;

/** Identity of a train run, the unit of work shared by every device on it. */
export const runKey = (trip: Pick<PushTrip, 'trainNumber' | 'date'>): string => `${trip.trainNumber}|${trip.date}`;
