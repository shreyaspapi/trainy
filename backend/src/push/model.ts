/**
 * Push notifications and Live Activity updates: what is stored per device and
 * per Live Activity, and the content state sent to the Lock Screen.
 *
 * A device registration holds the APNs token, the user's alert preferences
 * and their upcoming trips (with a PNR when they gave one). Each trip carries
 * what has already been sent for it, so an alert is never sent twice, also
 * across restarts.
 */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stationCode = z.string().regex(/^[A-Z0-9]{1,10}$/);

export const ApnsEnvironmentSchema = z.enum(['sandbox', 'production']);
export type ApnsEnvironment = z.infer<typeof ApnsEnvironmentSchema>;

export const PushPrefsSchema = z.strictObject({
  platform: z.boolean(),
  delays: z.boolean(),
  chart: z.boolean(),
  arrival: z.boolean(),
});
export type PushPrefs = z.infer<typeof PushPrefsSchema>;

/** One journey: a train run (`date` is the start date at the train's origin) and the user's own stations. */
export const PushTripSchema = z.strictObject({
  trainNumber: z.string().regex(/^\d{5}$/),
  date: isoDate,
  fromCode: stationCode,
  toCode: stationCode,
});
export type PushTrip = z.infer<typeof PushTripSchema>;

/** What has been sent for one trip of one device. */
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
});

export const StoredDeviceTripSchema = PushTripSchema.extend({
  pnr: z.string().regex(/^\d{10}$/).nullable(),
  /**
   * Platform alerts (Pro) are unlocked for this trip. They go out only when
   * this and `prefs.platform` are both true. Records stored before the field
   * existed followed `prefs.platform` alone.
   */
  platform: z.boolean().default(true),
  notified: NotifiedSchema,
});
export type StoredDeviceTrip = z.infer<typeof StoredDeviceTripSchema>;

const hexToken = z.string().regex(/^[0-9a-f]{64,200}$/);

export const StoredDeviceSchema = z.strictObject({
  token: hexToken,
  environment: ApnsEnvironmentSchema,
  prefs: PushPrefsSchema,
  trips: z.array(StoredDeviceTripSchema),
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

/** Identity of a train run, the unit of work shared by every device on it. */
export const runKey = (trip: Pick<PushTrip, 'trainNumber' | 'date'>): string => `${trip.trainNumber}|${trip.date}`;
