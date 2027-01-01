/**
 * Push registrations: devices (alert preferences and trips), Live Activities
 * (one journey each) and push-to-start tokens (journeys whose Live Activity
 * the server starts). The APNs token is the identifier, so no account is
 * needed. Inputs are validated by the HTTP layer.
 *
 * Trust: a device token is checked with Apple before it can cause any rail
 * lookup. A new token (or one moving to the other APNs environment) gets a
 * silent background push; a token APNs calls bad, unregistered or not for our
 * topic is refused, and one it accepts is marked `validated`. Without APNs
 * settings, or when APNs could not be reached, the registration is stored
 * unvalidated and is not watched (the watcher tries the check again later).
 * Live Activity and push-to-start tokens cannot be checked that way (any push
 * to them shows something), so each must name a device registered in the same
 * environment, and is watched only while that device is validated.
 *
 * A device registration and a push-to-start token are removed 30 days after
 * their last update, or after their last upcoming trip when that is later
 * (tickets are sold 60 days ahead, and the app may not be opened in between); a Live Activity 2 days after its last update, or as soon
 * as its journey ends.
 *
 * Android: a device registers with `platform: "android"` and its FCM token.
 * The check is an FCM `validate_only` send (nothing reaches the phone). Live
 * Activities and push-to-start are iOS only; Android follows journeys live
 * through Live Updates, a list of trips per FCM token, trusted through the
 * device registration with that same token.
 */
import { BadRequestError, NotFoundError, RateLimitedError } from '../domain/errors.js';
import { DAY_MS, istMidnightMs, toIstIso, type Clock } from '../domain/time.js';
import { isForeignToken, type PushSender } from './ApnsSender.js';
import { isForeignFcmToken, type FcmPushSender } from './FcmSender.js';
import {
  freshNotified,
  friendTripKey,
  tripKey,
  type ApnsEnvironment,
  type FriendAlertLevel,
  type PushPlatform,
  type PushPrefsInput,
  type PushTrip,
  type StoredDevice,
  type StoredLiveActivity,
  type StoredLiveUpdates,
  type StoredStartToken,
} from './model.js';
import type { PushRepository } from './PushRepository.js';

export const DEVICE_IDLE_MS = 30 * DAY_MS;
export const LIVE_ACTIVITY_MAX_MS = 2 * DAY_MS;
/** A trip is over at most this long after its start date (runs take under three days, plus lateness). */
const TRIP_SPAN_MS = 4 * DAY_MS;
/** However far off its trips are, a registration nobody touches goes after this long. */
export const DEVICE_IDLE_MAX_MS = 120 * DAY_MS;

/** When a registration with `trips`, last touched at `updatedAt`, is no longer needed. */
function idleUntil(updatedAt: string, trips: ReadonlyArray<{ date: string }>): number {
  const touched = Date.parse(updatedAt);
  const lastTrip = Math.max(0, ...trips.map((trip) => istMidnightMs(trip.date) + TRIP_SPAN_MS));
  return Math.max(touched + DEVICE_IDLE_MS, Math.min(lastTrip, touched + DEVICE_IDLE_MAX_MS));
}

export interface DeviceTripInput extends PushTrip {
  pnr: string | null;
}

/** A friend's journey to alert about (see `FriendAlertLevelSchema`). */
export interface FriendTripInput extends PushTrip {
  name: string;
  friendID: string;
  level: FriendAlertLevel;
}

export interface DeviceInput {
  /** Left out: `ios`. */
  platform?: PushPlatform | undefined;
  /** APNs environment; ignored (stored as `production`) on Android. */
  environment: ApnsEnvironment;
  /** `journey` left out (older app versions) is `false`. */
  prefs: PushPrefsInput;
  trips: DeviceTripInput[];
  /** Left out (older app versions): none. A registration with only friends' trips is watched like any other. */
  friendTrips?: FriendTripInput[] | undefined;
}

export interface LiveActivityInput extends PushTrip {
  environment: ApnsEnvironment;
  /** The phone's device token, registered with `PUT /v1/devices/:token` in the same environment. */
  deviceToken: string;
}

export interface StartTokenInput {
  environment: ApnsEnvironment;
  deviceToken: string;
  trips: PushTrip[];
}

export interface LiveUpdatesInput {
  /** The journeys the Android device follows live; an empty list stops them all. */
  trips: PushTrip[];
}

export type ValidationOutcome = 'validated' | 'removed' | 'pending';

export interface PushServiceOptions {
  repository: PushRepository;
  clock: Clock;
  /** Checks new device tokens with APNs. Without one (or a disabled one) nothing is validated. */
  sender?: PushSender;
  /** Checks new Android tokens with FCM. Without one (or a disabled one) no Android device is validated. */
  fcm?: FcmPushSender;
  /** The app's bundle ID, the topic of the check push. */
  topic?: string;
  /** Upper bound on stored records of each kind, as protection against someone filling the disk. */
  maxRecords?: number;
}

/** Live Activities followed per device at once (iOS shows only a few anyway). */
export const MAX_ACTIVITIES_PER_DEVICE = 20;

const FULL = 'Too many devices are registered right now. Please try again later.';
const TOO_MANY_ACTIVITIES = 'Too many Live Activities are registered for this device.';
const FOREIGN_TOKEN = 'This push token is not valid for Trainy.';
const UNKNOWN_DEVICE = 'This device is not registered for Trainy alerts yet. Register it first.';

export class PushService {
  readonly repository: PushRepository;
  private readonly clock: Clock;
  private readonly sender: PushSender | undefined;
  private readonly fcm: FcmPushSender | undefined;
  private readonly topic: string;
  private readonly maxRecords: number;

  constructor(options: PushServiceOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.sender = options.sender;
    this.fcm = options.fcm;
    this.topic = options.topic ?? 'in.co.trainy.app';
    this.maxRecords = options.maxRecords ?? 100_000;
  }

  /**
   * Replaces the registration of `token`. What was already sent for a trip
   * that is kept is remembered, so re-registering never repeats an alert.
   * A token not yet checked with APNs is checked first; one APNs refuses is
   * rejected with `bad_request` (and any old registration of it removed).
   */
  async registerDevice(token: string, input: DeviceInput): Promise<void> {
    const { devices } = this.repository;
    const platform = input.platform ?? 'ios';
    const environment: ApnsEnvironment = platform === 'android' ? 'production' : input.environment;
    const existing = devices.get(token);
    if (!existing) this.requireRoom(devices);
    const alreadyValid = existing !== null && existing.validated && existing.environment === environment && existing.platform === platform;
    const validated = alreadyValid || (await this.check(token, environment, platform)) === 'validated';

    // Read again: the record may have changed while APNs answered, and other
    // new tokens may have filled the store meanwhile.
    const current = devices.get(token);
    if (!current) this.requireRoom(devices);
    const before = new Map((current?.trips ?? []).map((trip) => [tripKey(trip), trip]));
    const seen = new Set<string>();
    const trips: StoredDevice['trips'] = [];
    for (const trip of input.trips) {
      const key = tripKey(trip);
      if (seen.has(key)) continue;
      seen.add(key);
      const previous = before.get(key);
      // A newly added PNR has not had its chart announced yet.
      const notified = previous ? { ...previous.notified, chart: previous.notified.chart && previous.pnr === trip.pnr } : freshNotified();
      trips.push({
        trainNumber: trip.trainNumber,
        date: trip.date,
        fromCode: trip.fromCode,
        toCode: trip.toCode,
        pnr: trip.pnr,
        notified,
      });
    }
    const friendsBefore = new Map((current?.friendTrips ?? []).map((trip) => [friendTripKey(trip), trip]));
    const friendsSeen = new Set<string>();
    const friendTrips: StoredDevice['friendTrips'] = [];
    for (const trip of input.friendTrips ?? []) {
      const key = friendTripKey(trip);
      if (friendsSeen.has(key)) continue;
      friendsSeen.add(key);
      friendTrips.push({
        trainNumber: trip.trainNumber,
        date: trip.date,
        fromCode: trip.fromCode,
        toCode: trip.toCode,
        name: trip.name,
        friendID: trip.friendID,
        level: trip.level,
        notified: friendsBefore.get(key)?.notified ?? freshNotified(),
      });
    }
    const stamp = toIstIso(this.clock.now());
    const { prefs } = input;
    devices.put({
      token,
      platform,
      environment,
      prefs: { platform: prefs.platform, delays: prefs.delays, chart: prefs.chart, arrival: prefs.arrival, journey: prefs.journey ?? false },
      trips,
      friendTrips,
      validated,
      createdAt: current?.createdAt ?? stamp,
      updatedAt: stamp,
    });
  }

  /** Removes the registration and the push-to-start tokens and Live Updates tied to it; unknown tokens are not an error. */
  unregisterDevice(token: string): void {
    this.repository.devices.delete(token);
    this.repository.liveUpdates.delete(token);
    for (const start of this.repository.startTokens.list()) {
      if (start.deviceToken === token) this.repository.startTokens.delete(start.token);
    }
  }

  /**
   * Checks a stored, unvalidated device with APNs again (the watcher does this
   * after a check that failed for a reason that may pass). `updatedAt` is not
   * touched: only the app's own registrations keep a device alive.
   */
  async revalidate(token: string): Promise<ValidationOutcome> {
    const device = this.repository.devices.get(token);
    if (!device) return 'removed';
    if (device.validated) return 'validated';
    let outcome: ValidationOutcome;
    try {
      outcome = await this.check(token, device.environment, device.platform);
    } catch {
      return 'removed';
    }
    if (outcome === 'validated') {
      const current = this.repository.devices.get(token);
      if (current && current.environment === device.environment && current.platform === device.platform) {
        this.repository.devices.put({ ...current, validated: true });
      }
    }
    return outcome;
  }

  /** True when work for a Live Activity or start token tied to `deviceToken` may be done. */
  isTrusted(deviceToken: string | null, environment: ApnsEnvironment): boolean {
    if (deviceToken === null) return false;
    const device = this.repository.devices.get(deviceToken);
    return device !== null && device.platform === 'ios' && device.validated && device.environment === environment;
  }

  registerLiveActivity(token: string, input: LiveActivityInput): void {
    this.requireDevice(input.deviceToken, input.environment);
    const { liveActivities } = this.repository;
    const existing = liveActivities.get(token);
    if (!existing && liveActivities.size >= this.maxRecords) {
      this.removeExpired();
      if (liveActivities.size >= this.maxRecords) throw new RateLimitedError(FULL);
    }
    const others = liveActivities.list().filter((activity) => activity.deviceToken === input.deviceToken && activity.token !== token);
    if (others.length >= MAX_ACTIVITIES_PER_DEVICE) throw new RateLimitedError(TOO_MANY_ACTIVITIES);
    const stamp = toIstIso(this.clock.now());
    const trip: PushTrip = { trainNumber: input.trainNumber, date: input.date, fromCode: input.fromCode, toCode: input.toCode };
    const sameTrip = existing !== null && tripKey(existing) === tripKey(trip);
    const record: StoredLiveActivity = {
      ...trip,
      token,
      environment: input.environment,
      deviceToken: input.deviceToken,
      createdAt: sameTrip ? existing.createdAt : stamp,
      updatedAt: stamp,
      lastSent: sameTrip ? existing.lastSent : null,
    };
    liveActivities.put(record);
  }

  unregisterLiveActivity(token: string): void {
    this.repository.liveActivities.delete(token);
  }

  /**
   * Replaces the trips a push-to-start token starts Live Activities for.
   * A trip that stays keeps its `started` mark, so no activity is started twice.
   */
  registerStartToken(token: string, input: StartTokenInput): void {
    this.requireDevice(input.deviceToken, input.environment);
    const { startTokens } = this.repository;
    const existing = startTokens.get(token);
    if (!existing && startTokens.size >= this.maxRecords) {
      this.removeExpired();
      if (startTokens.size >= this.maxRecords) throw new RateLimitedError(FULL);
    }
    const started = new Map((existing?.trips ?? []).map((trip) => [tripKey(trip), trip.started]));
    const seen = new Set<string>();
    const trips: StoredStartToken['trips'] = [];
    for (const trip of input.trips) {
      const key = tripKey(trip);
      if (seen.has(key)) continue;
      seen.add(key);
      trips.push({ trainNumber: trip.trainNumber, date: trip.date, fromCode: trip.fromCode, toCode: trip.toCode, started: started.get(key) ?? false });
    }
    // A phone has one push-to-start token at a time: a new one replaces the old.
    for (const other of startTokens.list()) {
      if (other.deviceToken === input.deviceToken && other.token !== token) startTokens.delete(other.token);
    }
    const stamp = toIstIso(this.clock.now());
    startTokens.put({
      token,
      environment: input.environment,
      deviceToken: input.deviceToken,
      trips,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    });
  }

  unregisterStartToken(token: string): void {
    this.repository.startTokens.delete(token);
  }

  /**
   * Replaces the journeys an Android device follows live. The device must be
   * registered as Android with this same FCM token. A trip that stays keeps
   * what was last sent for it, so it is not sent again; an empty list removes
   * the record.
   */
  registerLiveUpdates(token: string, input: LiveUpdatesInput): void {
    const device = this.repository.devices.get(token);
    if (!device || device.platform !== 'android') throw new NotFoundError(UNKNOWN_DEVICE);
    const { liveUpdates } = this.repository;
    if (input.trips.length === 0) {
      liveUpdates.delete(token);
      return;
    }
    const existing = liveUpdates.get(token);
    if (!existing) this.requireRoom(liveUpdates);
    const before = new Map((existing?.trips ?? []).map((trip) => [tripKey(trip), trip.lastSent]));
    const seen = new Set<string>();
    const trips: StoredLiveUpdates['trips'] = [];
    for (const trip of input.trips) {
      const key = tripKey(trip);
      if (seen.has(key)) continue;
      seen.add(key);
      trips.push({ trainNumber: trip.trainNumber, date: trip.date, fromCode: trip.fromCode, toCode: trip.toCode, lastSent: before.get(key) ?? null });
    }
    const stamp = toIstIso(this.clock.now());
    liveUpdates.put({ token, trips, createdAt: existing?.createdAt ?? stamp, updatedAt: stamp });
  }

  unregisterLiveUpdates(token: string): void {
    this.repository.liveUpdates.delete(token);
  }

  /** Drops devices and start tokens past `idleUntil` and Live Activities and Live Updates older than 2 days. Answers how many went. */
  removeExpired(): number {
    const now = this.clock.now();
    const { devices, liveActivities, startTokens, liveUpdates } = this.repository;
    let removed = 0;
    for (const device of devices.list()) {
      if (now > idleUntil(device.updatedAt, [...device.trips, ...device.friendTrips]) && devices.delete(device.token)) removed += 1;
    }
    for (const activity of liveActivities.list()) {
      if (now - Date.parse(activity.updatedAt) > LIVE_ACTIVITY_MAX_MS && liveActivities.delete(activity.token)) removed += 1;
    }
    for (const start of startTokens.list()) {
      if (now > idleUntil(start.updatedAt, start.trips) && startTokens.delete(start.token)) removed += 1;
    }
    for (const record of liveUpdates.list()) {
      if (now - Date.parse(record.updatedAt) > LIVE_ACTIVITY_MAX_MS && liveUpdates.delete(record.token)) removed += 1;
    }
    return removed;
  }

  /** Throws `rate_limited` when `store` is full even after expired records are dropped. */
  private requireRoom(store: { readonly size: number }): void {
    if (store.size < this.maxRecords) return;
    this.removeExpired();
    if (store.size >= this.maxRecords) throw new RateLimitedError(FULL);
  }

  private requireDevice(deviceToken: string, environment: ApnsEnvironment): void {
    const device = this.repository.devices.get(deviceToken);
    if (!device || device.platform !== 'ios' || device.environment !== environment) throw new NotFoundError(UNKNOWN_DEVICE);
  }

  /**
   * A silent background push to `token` (on Android, an FCM `validate_only`
   * send). `removed` (after throwing) when APNs or FCM says the token is not
   * ours: the registration is refused and any old one dropped. `pending` when
   * the service is off or could not tell.
   */
  private async check(token: string, environment: ApnsEnvironment, platform: PushPlatform): Promise<ValidationOutcome> {
    if (platform === 'android') {
      if (!this.fcm?.enabled) return 'pending';
      const result = await this.fcm.send({ token, data: { kind: 'check' }, validateOnly: true });
      if (result.ok) return 'validated';
      if (isForeignFcmToken(result)) {
        this.unregisterDevice(token);
        throw new BadRequestError(FOREIGN_TOKEN);
      }
      return 'pending';
    }
    if (!this.sender?.enabled) return 'pending';
    const result = await this.sender.send({
      token,
      environment,
      pushType: 'background',
      topic: this.topic,
      priority: 5,
      payload: { aps: { 'content-available': 1 } },
    });
    if (result.ok) return 'validated';
    if (isForeignToken(result)) {
      this.unregisterDevice(token);
      throw new BadRequestError(FOREIGN_TOKEN);
    }
    return 'pending';
  }
}
