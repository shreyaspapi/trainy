/**
 * Push registrations: devices (alert preferences and trips) and Live
 * Activities (one journey each). The APNs token is the identifier, so no
 * account is needed. Inputs are validated by the HTTP layer.
 *
 * A device registration is removed 30 days after its last update; a Live
 * Activity 2 days after its last update, or as soon as its journey ends.
 */
import { RateLimitedError } from '../domain/errors.js';
import { DAY_MS, toIstIso, type Clock } from '../domain/time.js';
import {
  freshNotified,
  tripKey,
  type ApnsEnvironment,
  type PushPrefs,
  type PushTrip,
  type StoredDevice,
  type StoredLiveActivity,
} from './model.js';
import type { PushRepository } from './PushRepository.js';

export const DEVICE_IDLE_MS = 30 * DAY_MS;
export const LIVE_ACTIVITY_MAX_MS = 2 * DAY_MS;

export interface DeviceInput {
  environment: ApnsEnvironment;
  prefs: PushPrefs;
  trips: Array<PushTrip & { pnr: string | null }>;
}

export interface LiveActivityInput extends PushTrip {
  environment: ApnsEnvironment;
}

export interface PushServiceOptions {
  repository: PushRepository;
  clock: Clock;
  /** Upper bound on stored records of each kind, as protection against someone filling the disk. */
  maxRecords?: number;
}

const FULL = 'Too many devices are registered right now. Please try again later.';

export class PushService {
  readonly repository: PushRepository;
  private readonly clock: Clock;
  private readonly maxRecords: number;

  constructor(options: PushServiceOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.maxRecords = options.maxRecords ?? 100_000;
  }

  /**
   * Replaces the registration of `token`. What was already sent for a trip
   * that is kept is remembered, so re-registering never repeats an alert.
   */
  registerDevice(token: string, input: DeviceInput): void {
    const { devices } = this.repository;
    const now = this.clock.now();
    const existing = devices.get(token);
    if (!existing && devices.size >= this.maxRecords) {
      this.removeExpired();
      if (devices.size >= this.maxRecords) throw new RateLimitedError(FULL);
    }
    const before = new Map((existing?.trips ?? []).map((trip) => [tripKey(trip), trip]));
    const seen = new Set<string>();
    const trips: StoredDevice['trips'] = [];
    for (const trip of input.trips) {
      const key = tripKey(trip);
      if (seen.has(key)) continue;
      seen.add(key);
      const previous = before.get(key);
      // A newly added PNR has not had its chart announced yet.
      const notified = previous ? { ...previous.notified, chart: previous.notified.chart && previous.pnr === trip.pnr } : freshNotified();
      trips.push({ trainNumber: trip.trainNumber, date: trip.date, fromCode: trip.fromCode, toCode: trip.toCode, pnr: trip.pnr, notified });
    }
    const stamp = toIstIso(now);
    devices.put({
      token,
      environment: input.environment,
      prefs: { ...input.prefs },
      trips,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    });
  }

  /** Removes the registration; unknown tokens are not an error. */
  unregisterDevice(token: string): void {
    this.repository.devices.delete(token);
  }

  registerLiveActivity(token: string, input: LiveActivityInput): void {
    const { liveActivities } = this.repository;
    const existing = liveActivities.get(token);
    if (!existing && liveActivities.size >= this.maxRecords) {
      this.removeExpired();
      if (liveActivities.size >= this.maxRecords) throw new RateLimitedError(FULL);
    }
    const stamp = toIstIso(this.clock.now());
    const trip: PushTrip = { trainNumber: input.trainNumber, date: input.date, fromCode: input.fromCode, toCode: input.toCode };
    const sameTrip = existing !== null && tripKey(existing) === tripKey(trip);
    const record: StoredLiveActivity = {
      ...trip,
      token,
      environment: input.environment,
      createdAt: sameTrip ? existing.createdAt : stamp,
      updatedAt: stamp,
      lastSent: sameTrip ? existing.lastSent : null,
    };
    liveActivities.put(record);
  }

  unregisterLiveActivity(token: string): void {
    this.repository.liveActivities.delete(token);
  }

  /** Drops devices not updated for 30 days and Live Activities older than 2 days. Answers how many went. */
  removeExpired(): number {
    const now = this.clock.now();
    let removed = 0;
    for (const device of this.repository.devices.list()) {
      if (now - Date.parse(device.updatedAt) > DEVICE_IDLE_MS && this.repository.devices.delete(device.token)) removed += 1;
    }
    for (const activity of this.repository.liveActivities.list()) {
      if (now - Date.parse(activity.updatedAt) > LIVE_ACTIVITY_MAX_MS && this.repository.liveActivities.delete(activity.token)) {
        removed += 1;
      }
    }
    return removed;
  }
}
