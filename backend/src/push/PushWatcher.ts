/**
 * The push watcher: once a minute, looks at every trip with a device
 * registration or a Live Activity whose journey is near, and sends alerts and
 * Lock Screen updates when something changed.
 *
 * Budget rules:
 * - Work is grouped per train run (number and date): however many devices
 *   follow a run, it is read once per tick, through `RailService`, so the
 *   cache and the live refresh rules apply (a new live reading at most every
 *   `LIVE_REFRESH_SECONDS`, shared with app users).
 * - Only runs with a trip in its watch window are read: from 6 h before the
 *   scheduled departure at the user's station until an hour after the arrival
 *   at theirs (plus the delay). Trips far from today cost nothing.
 * - While every trip of a run is more than 2 h from departure, the run is read
 *   at most every 15 min.
 * - Track geometry and formation are never fetched for it.
 * - A PNR is looked up at most every 30 min per PNR, only for chart alerts,
 *   only in the 6 h before departure.
 * - Only devices APNs has accepted (`validated`) are watched, and Live
 *   Activities and start tokens only while their device is. At most
 *   `maxRuns` runs (default 300) are looked at per tick, nearest dates first.
 * - Friends' trains a device follows join the same per-run grouping as own
 *   trips: a run is read once per tick whoever's trip, own or a friend's, is
 *   on it, so friends' trains cost an upstream call only for a run nobody
 *   else is watching.
 *
 * What was sent is stored with each registration, so a restart never repeats
 * an alert, and a Live Activity is updated only when its content changes.
 *
 * Expired registrations are removed on a separate timer, which runs whether
 * or not APNs is set up.
 *
 * Android devices get the same alerts as FCM data messages, and Live Updates
 * (the app's own ongoing notification) get the same content state as a Live
 * Activity update. Each platform is watched only while its sender is set up.
 */
import { createHash } from 'node:crypto';
import type { PnrStatus, Train } from '../domain/contract.js';
import type { Timetable } from '../domain/model.js';
import { runsOn } from '../domain/refresh.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, addDays, istDateOf, istMidnightMs, type Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import type { RailService } from '../services/RailService.js';
import type { PushResult, PushSender } from './ApnsSender.js';
import { DisabledFcmSender, type FcmPushSender } from './FcmSender.js';
import {
  WATCH_LEAD_MS,
  WATCH_MAX_DELAY_MS,
  WATCH_TAIL_MS,
  alertTitle,
  approachingText,
  arrivalText,
  cancelledText,
  chartText,
  contentStateOf,
  delayText,
  departedText,
  friendApproachingText,
  friendArrivedText,
  friendCancelledText,
  friendDelayText,
  friendDepartedText,
  friendPlatformText,
  inWatchWindow,
  nextStopText,
  platformText,
  scheduledJourney,
  startText,
  viewJourney,
  type FriendAlertText,
  type JourneyView,
  type LocalizedText,
} from './journey.js';
import {
  ACTIVITY_ATTRIBUTES_TYPE,
  friendTripKey,
  runKey,
  tripKey,
  type ActivityAttributes,
  type ApnsEnvironment,
  type ContentState,
  type Notified,
  type PushPlatform,
  type PushTrip,
  type StartTrip,
  type StoredDevice,
  type StoredLiveActivity,
  type StoredStartToken,
} from './model.js';
import type { PushService } from './PushService.js';

export const TICK_MS = MINUTE_MS;
/** How often expired registrations are removed. */
export const EXPIRY_MS = 10 * MINUTE_MS;
/** A Live Activity is started by push this long before the expected departure at `fromCode`. */
export const START_LEAD_MS = 3 * HOUR_MS;
/** An unvalidated device is checked with APNs again at most this often. */
export const REVALIDATE_MS = 15 * MINUTE_MS;
const REVALIDATE_PER_TICK = 20;
export const DEFAULT_MAX_RUNS = 300;
/** A change of delay by this much is announced (also the first delay this large). */
export const DELAY_STEP_MINUTES = 15;
export const ARRIVAL_NOTICE_MS = 15 * MINUTE_MS;
/** The "approaching" alert of the `arrival` preference goes out this long before the expected arrival. */
export const APPROACHING_NOTICE_MS = 30 * MINUTE_MS;
/** A departure is announced only this soon after it; one seen later is passed over quietly. */
export const DEPARTED_NOTICE_MS = 30 * MINUTE_MS;
/** A friend's train is announced as nearly there this long before its expected arrival. */
export const FRIEND_APPROACHING_MS = 60 * MINUTE_MS;
/** Closer than this to arrival, the "nearly there" alert is left out (the arrival follows soon). */
export const FRIEND_APPROACHING_MIN_MS = 10 * MINUTE_MS;
/** A friend's arrival is announced only this soon after it. */
export const FRIEND_ARRIVED_NOTICE_MS = HOUR_MS;
/** `basics`: a friend's delay is announced from 30 min, and again each time it grows by 30 more. */
export const FRIEND_DELAY_STEP_MINUTES = 30;
export const PNR_CHECK_MS = 30 * MINUTE_MS;
/** How often a run whose trips all depart more than `FAR_DEPARTURE_MS` from now is read. */
export const FAR_CHECK_MS = 15 * MINUTE_MS;
export const FAR_DEPARTURE_MS = 2 * HOUR_MS;
const LIVE_ACTIVITY_STALE_MS = 30 * MINUTE_MS;
const LIVE_ACTIVITY_DISMISS_MS = 15 * MINUTE_MS;
const SEND_CONCURRENCY = 10;
/** How long APNs keeps trying to reach a phone that is off: past this, an alert about the moment only misleads. */
const ALERT_TTL_MS = HOUR_MS;
/** ...except for news that stays true. */
const LASTING_ALERT_TTL_MS = 12 * HOUR_MS;
const LASTING_ALERTS: ReadonlySet<AlertKind> = new Set(['cancelled', 'chart', 'friendCancelled', 'friendArrived']);
/** Alerts where a later one makes the earlier one wrong: it replaces it on the phone instead of joining it. */
const REPLACES: Partial<Record<AlertKind, string>> = {
  platform: 'platform',
  delay: 'delay',
  approaching: 'arriving',
  nextStop: 'arriving',
  arrival: 'arriving',
  friendPlatform: 'platform',
  friendDelay: 'delay',
  friendApproaching: 'arriving',
  friendArrived: 'arriving',
};

export interface PushWatcherOptions {
  rail: RailService;
  push: PushService;
  sender: PushSender;
  /** Sends to Android devices; left out, Android devices are not watched. */
  fcm?: FcmPushSender;
  clock: Clock;
  logger?: Logger;
  /** Bundle ID; alerts go to it, Live Activity updates to `<topic>.push-type.liveactivity`. */
  topic: string;
  tickMs?: number;
  /** Most train runs looked at per tick (`PUSH_MAX_RUNS`). */
  maxRuns?: number;
}

export interface TickStats {
  runs: number;
  alerts: number;
  liveActivityUpdates: number;
  liveActivityStarts: number;
  failed: number;
  removed: number;
  /** Runs left out because of `maxRuns`. */
  skippedRuns: number;
  /** Why sends failed, by APNs or FCM reason (`Timeout`, `BadTopic`...). Empty when none did. */
  failures: Record<string, number>;
}

interface RunWork {
  trainNumber: string;
  date: string;
  /** Device token and trip key of every device trip on this run. */
  deviceTrips: Array<{ token: string; key: string }>;
  /** Device token and friend trip key of every friend's trip on this run. */
  friendTrips: Array<{ token: string; key: string }>;
  activities: string[];
  /** Start token and trip key of every Live Activity to start on this run. */
  starts: Array<{ token: string; key: string }>;
  /** FCM token and trip key of every Android Live Update on this run. */
  liveUpdates: Array<{ token: string; key: string }>;
}

/**
 * What an alert is about. Sent to Android as the data message's `kind` (iOS
 * payloads are unchanged): own trips, then friends' trips.
 */
export type AlertKind =
  | 'platform'
  | 'departed'
  | 'delay'
  | 'cancelled'
  | 'approaching'
  | 'arrival'
  | 'nextStop'
  | 'chart'
  | 'friendArrived'
  | 'friendCancelled'
  | 'friendDeparted'
  | 'friendDelay'
  | 'friendPlatform'
  | 'friendApproaching';

/** One alert to send, and what to remember once it is out. */
interface Alert {
  kind: AlertKind;
  title: string;
  /** Only friends' titles are sentences to translate; own trips' are the train's number and name. */
  titleText?: LocalizedText;
  body: LocalizedText;
  apply: (notified: Notified) => void;
}

/** Failures worth trying again on the next tick. */
const isTransient = (result: PushResult): boolean =>
  !result.ok &&
  (result.status === 0 ||
    result.status === 429 ||
    result.status >= 500 ||
    // Our own key was refused: nothing was wrong with the alert.
    (result.status === 403 && (result.reason?.endsWith('ProviderToken') ?? false)));

function countFailure(stats: TickStats, result: PushResult): void {
  if (result.ok) return;
  stats.failed += 1;
  const reason = result.reason ?? `HTTP ${result.status}`;
  stats.failures[reason] = (stats.failures[reason] ?? 0) + 1;
}

/** Same thread and subject, same id: 32 hex characters, well inside APNs' 64 bytes whatever the thread. */
const collapseIdOf = (threadId: string, subject: string): string =>
  createHash('sha256').update(`${threadId}|${subject}`).digest('hex').slice(0, 32);

const seconds = (ms: number): number => Math.floor(ms / 1000);

export class PushWatcher {
  private readonly rail: RailService;
  private readonly push: PushService;
  private readonly sender: PushSender;
  private readonly fcm: FcmPushSender;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly topic: string;
  private readonly tickMs: number;
  private readonly maxRuns: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private expiryTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private announcedDisabled = false;
  /** Last delay seen per run, to know how long a late run stays in its window. */
  private readonly runDelays = new Map<string, { delay: number; at: number }>();
  /** When each run was last read. */
  private readonly runCheckedAt = new Map<string, number>();
  /** Last PNR lookup per PNR, shared by every device with it. */
  private readonly pnrChecks = new Map<string, { at: number; status: Promise<PnrStatus | null> }>();
  /** When each unvalidated device was last checked with APNs again. */
  private readonly validationTries = new Map<string, number>();

  constructor(options: PushWatcherOptions) {
    this.rail = options.rail;
    this.push = options.push;
    this.sender = options.sender;
    this.fcm = options.fcm ?? new DisabledFcmSender();
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.topic = options.topic;
    this.tickMs = options.tickMs ?? TICK_MS;
    this.maxRuns = Math.max(1, options.maxRuns ?? DEFAULT_MAX_RUNS);
  }

  /**
   * Starts removing expired registrations (always) and ticking (only with
   * APNs or FCM settings; without both nothing is watched, but registrations
   * are still stored and still expire).
   */
  start(): void {
    if (!this.expiryTimer) {
      this.expire();
      this.expiryTimer = setInterval(() => this.expire(), EXPIRY_MS);
      this.expiryTimer.unref();
    }
    if (this.timer) return;
    if (!this.enabled) {
      if (this.announcedDisabled) return;
      this.announcedDisabled = true;
      this.logger.info({}, 'push notifications disabled: APNS_KEY_ID and APNS_PRIVATE_KEY are not set, nor FCM_SERVICE_ACCOUNT');
      return;
    }
    this.timer = setInterval(() => {
      this.tick().catch((error: unknown) => this.logger.error({ err: (error as Error).message }, 'push tick failed'));
    }, this.tickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.expiryTimer) clearInterval(this.expiryTimer);
    this.timer = null;
    this.expiryTimer = null;
    this.sender.close();
    this.fcm.close();
  }

  /** Whether anything can be sent at all. */
  private get enabled(): boolean {
    return this.sender.enabled || this.fcm.enabled;
  }

  private platformEnabled(platform: PushPlatform): boolean {
    return platform === 'android' ? this.fcm.enabled : this.sender.enabled;
  }

  /** Removes registrations past their published lifetime. Answers how many went. */
  expire(): number {
    try {
      const removed = this.push.removeExpired();
      if (removed > 0) this.logger.info({ removed }, 'push registrations expired');
      return removed;
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'push expiry failed');
      return 0;
    }
  }

  /** One pass over every registration. Overlapping calls return at once. */
  async tick(): Promise<TickStats> {
    const stats: TickStats = { runs: 0, alerts: 0, liveActivityUpdates: 0, liveActivityStarts: 0, failed: 0, removed: 0, skippedRuns: 0, failures: {} };
    if (!this.enabled || this.running) return stats;
    this.running = true;
    try {
      const now = this.clock.now();
      this.forgetOld(now);
      stats.removed += await this.revalidatePending(now);
      const runs = this.collectRuns(now);
      for (const [index, run] of runs.entries()) {
        // The cap counts live readings taken, so runs outside their watch
        // window cost nothing and never hold back the ones that are open.
        if (stats.runs >= this.maxRuns) {
          stats.skippedRuns = runs.length - index;
          this.logger.warn({ runs: runs.length, maxRuns: this.maxRuns }, 'push watch capped: raise PUSH_MAX_RUNS');
          break;
        }
        await this.watchRun(run, now, stats);
      }
      if (stats.alerts + stats.liveActivityUpdates + stats.liveActivityStarts + stats.failed + stats.removed > 0) {
        if (stats.failed > 0) this.logger.warn({ ...stats }, 'push tick');
        else this.logger.info({ ...stats }, 'push tick');
      }
      return stats;
    } finally {
      this.running = false;
    }
  }

  /** Checks devices whose APNs check failed for a reason that may pass, a few per tick. Answers how many were removed. */
  private async revalidatePending(now: number): Promise<number> {
    let removed = 0;
    let tried = 0;
    for (const device of this.push.repository.devices.list()) {
      if (device.validated || !this.platformEnabled(device.platform)) continue;
      if (tried >= REVALIDATE_PER_TICK) break;
      const last = this.validationTries.get(device.token);
      if (last !== undefined && now - last < REVALIDATE_MS) continue;
      this.validationTries.set(device.token, now);
      tried += 1;
      if ((await this.push.revalidate(device.token)) === 'removed') removed += 1;
    }
    return removed;
  }

  /**
   * Runs near today that some trusted registration cares about, nearest
   * dates first (so the cap leaves out the ones furthest from today).
   */
  private collectRuns(now: number): RunWork[] {
    const today = istDateOf(now);
    // The watch window opens at most a day before the start date and closes
    // within four days after it (runs take under three days, plus lateness).
    const earliest = addDays(today, -4);
    const latest = addDays(today, 1);
    const near = (date: string) => date >= earliest && date <= latest;
    const runs = new Map<string, RunWork>();
    const workFor = (trainNumber: string, date: string): RunWork => {
      const key = runKey({ trainNumber, date });
      let work = runs.get(key);
      if (!work) {
        work = { trainNumber, date, deviceTrips: [], friendTrips: [], activities: [], starts: [], liveUpdates: [] };
        runs.set(key, work);
      }
      return work;
    };
    /** Validated iOS devices and their environment: only their Live Activities and starts are watched. */
    const trusted = new Map<string, ApnsEnvironment>();
    /** Validated Android devices: only their Live Updates are watched. */
    const trustedAndroid = new Set<string>();
    for (const device of this.push.repository.devices.list()) {
      if (!device.validated || !this.platformEnabled(device.platform)) continue;
      if (device.platform === 'android') trustedAndroid.add(device.token);
      else trusted.set(device.token, device.environment);
      const { platform, delays, chart, arrival, journey } = device.prefs;
      for (const trip of device.trips) {
        if (trip.notified.done || !near(trip.date)) continue;
        if (!platform && !delays && !arrival && !journey && !(chart && trip.pnr !== null)) continue;
        workFor(trip.trainNumber, trip.date).deviceTrips.push({ token: device.token, key: tripKey(trip) });
      }
      // Every level asks for at least the arrival, so each friend's trip is worth watching.
      for (const trip of device.friendTrips) {
        if (trip.notified.done || !near(trip.date)) continue;
        workFor(trip.trainNumber, trip.date).friendTrips.push({ token: device.token, key: friendTripKey(trip) });
      }
    }
    const isTrusted = (deviceToken: string | null, environment: ApnsEnvironment) =>
      deviceToken !== null && trusted.get(deviceToken) === environment;
    for (const activity of this.push.repository.liveActivities.list()) {
      if (!near(activity.date) || !isTrusted(activity.deviceToken, activity.environment)) continue;
      workFor(activity.trainNumber, activity.date).activities.push(activity.token);
    }
    for (const start of this.push.repository.startTokens.list()) {
      if (!isTrusted(start.deviceToken, start.environment)) continue;
      for (const trip of start.trips) {
        if (trip.started || !near(trip.date)) continue;
        workFor(trip.trainNumber, trip.date).starts.push({ token: start.token, key: tripKey(trip) });
      }
    }
    for (const record of this.push.repository.liveUpdates.list()) {
      if (!trustedAndroid.has(record.token)) continue;
      for (const trip of record.trips) {
        if (!near(trip.date)) continue;
        workFor(trip.trainNumber, trip.date).liveUpdates.push({ token: record.token, key: tripKey(trip) });
      }
    }
    const distance = (date: string) => Math.abs(istMidnightMs(date) - istMidnightMs(today)) / DAY_MS;
    return [...runs.values()].sort((a, b) => distance(a.date) - distance(b.date));
  }

  private async watchRun(run: RunWork, now: number, stats: TickStats): Promise<void> {
    const key = runKey(run);
    let timetable;
    try {
      timetable = await this.rail.getTimetable(run.trainNumber);
    } catch {
      return;
    }
    if (!runsOn(timetable, run.date)) return;

    const known = this.runDelays.get(key)?.delay;
    const devices = this.push.repository.devices;
    const activities = this.push.repository.liveActivities;
    const deviceTrips = run.deviceTrips
      .map(({ token, key: tripId }) => {
        const device = devices.get(token);
        const trip = device?.trips.find((candidate) => tripKey(candidate) === tripId);
        return device && trip ? { device, trip } : null;
      })
      .filter((entry) => entry !== null)
      .filter(({ trip }) => inWatchWindow(timetable, trip, now, known));

    const friendTrips = run.friendTrips
      .map(({ token, key: tripId }) => {
        const device = devices.get(token);
        const trip = device?.friendTrips.find((candidate) => friendTripKey(candidate) === tripId);
        return device && trip ? { device, trip } : null;
      })
      .filter((entry) => entry !== null)
      .filter(({ trip }) => inWatchWindow(timetable, trip, now, known));

    const liveActivities: StoredLiveActivity[] = [];
    for (const token of run.activities) {
      const activity = activities.get(token);
      if (!activity) continue;
      if (inWatchWindow(timetable, activity, now, known)) liveActivities.push(activity);
      else if (this.windowPassed(timetable, activity, now, known)) {
        // The journey is long over and no end was ever sent (no data): iOS ends it on its own.
        activities.delete(token);
        stats.removed += 1;
      }
    }

    const startTokens = this.push.repository.startTokens;
    const starts = run.starts
      .map(({ token, key: tripId }) => {
        const record = startTokens.get(token);
        const trip = record?.trips.find((candidate) => tripKey(candidate) === tripId);
        return record && trip && !trip.started ? { record, trip } : null;
      })
      .filter((entry) => entry !== null)
      .filter(({ trip }) => inWatchWindow(timetable, trip, now, known));

    const liveUpdateStore = this.push.repository.liveUpdates;
    const liveUpdates: Array<{ token: string; trip: PushTrip }> = [];
    for (const { token, key: tripId } of run.liveUpdates) {
      const trip = liveUpdateStore.get(token)?.trips.find((candidate) => tripKey(candidate) === tripId);
      if (!trip) continue;
      if (inWatchWindow(timetable, trip, now, known)) liveUpdates.push({ token, trip });
      else if (this.windowPassed(timetable, trip, now, known)) {
        // Long over with no end ever sent (no data): the app ends it on its own.
        if (this.dropLiveUpdate(token, tripId)) stats.removed += 1;
      }
    }

    if (deviceTrips.length === 0 && friendTrips.length === 0 && liveActivities.length === 0 && starts.length === 0 && liveUpdates.length === 0) return;

    // Far from departure, a run is read less often. A Live Activity due to
    // start counts as near (no live reading is taken that early anyway).
    const departureOf = (trip: PushTrip) => scheduledJourney(timetable, trip)?.departure ?? now;
    const departures = [
      ...[
        ...deviceTrips.map(({ trip }) => trip),
        ...friendTrips.map(({ trip }) => trip),
        ...liveActivities,
        ...liveUpdates.map(({ trip }) => trip),
      ].filter(
        (trip) => departureOf(trip) - now <= FAR_DEPARTURE_MS,
      ),
      ...starts.filter(({ trip }) => departureOf(trip) - now <= START_LEAD_MS),
    ];
    const lastChecked = this.runCheckedAt.get(key);
    if (departures.length === 0 && lastChecked !== undefined && now - lastChecked < FAR_CHECK_MS) return;

    let train: Train;
    let readingAt: number;
    try {
      const result = await this.rail.getTrain(run.trainNumber, run.date, { extras: false });
      train = result.data;
      readingAt = result.readingAt;
    } catch {
      return;
    }
    stats.runs += 1;
    this.runCheckedAt.set(key, now);
    this.runDelays.set(key, { delay: train.live?.delayMinutes ?? 0, at: now });

    const pushes: Array<() => Promise<void>> = [];
    for (const { device, trip } of deviceTrips) {
      const view = viewJourney(train, trip, now);
      if (!view) continue;
      pushes.push(() => this.alertDevice(device, tripKey(trip), train, view, now, stats));
    }
    for (const { device, trip } of friendTrips) {
      const view = viewJourney(train, trip, now);
      if (!view) continue;
      pushes.push(() => this.alertFriend(device, friendTripKey(trip), train, view, now, stats));
    }
    for (const activity of liveActivities) {
      const view = viewJourney(train, activity, now);
      if (!view) continue;
      pushes.push(() => this.updateLiveActivity(activity, view, readingAt, now, stats));
    }
    for (const { record, trip } of starts) {
      const view = viewJourney(train, trip, now);
      if (!view) continue;
      // The app may already have started this one itself (and registered its update token).
      const running = liveActivities.some((activity) => activity.deviceToken === record.deviceToken && tripKey(activity) === tripKey(trip));
      pushes.push(() => this.startLiveActivity(record, trip, train, view, readingAt, now, running, stats));
    }
    for (const { token, trip } of liveUpdates) {
      const view = viewJourney(train, trip, now);
      if (!view) continue;
      pushes.push(() => this.sendLiveUpdate(token, tripKey(trip), view, readingAt, now, stats));
    }
    await inBatches(pushes, SEND_CONCURRENCY);
  }

  private windowPassed(timetable: Timetable, trip: PushTrip, now: number, known: number | undefined): boolean {
    const journey = scheduledJourney(timetable, trip);
    if (!journey) return true;
    const delayMs = known === undefined ? WATCH_MAX_DELAY_MS : Math.min(WATCH_MAX_DELAY_MS, Math.max(0, known) * MINUTE_MS);
    return now > journey.arrival + WATCH_TAIL_MS + delayMs;
  }

  // ---- Alerts

  private async alertDevice(device: StoredDevice, key: string, train: Train, view: JourneyView, now: number, stats: TickStats): Promise<void> {
    const trip = device.trips.find((candidate) => tripKey(candidate) === key);
    if (!trip) return;
    const { prefs } = device;
    const pnr = trip.pnr;
    const before = trip.notified;
    const after: Notified = { ...before };
    const alerts: Alert[] = [];
    const title = alertTitle(train);
    const alert = (kind: AlertKind, body: LocalizedText, apply: (notified: Notified) => void) => alerts.push({ kind, title, body, apply });

    if (view.status === 'cancelled') {
      // Done only once the notice is out (or refused for good): a failure that may pass is tried again next tick.
      if (prefs.delays && !before.cancelled) {
        alert('cancelled', cancelledText(trip.date), (n) => {
          n.cancelled = true;
          n.done = true;
        });
      } else after.done = true;
    } else if (view.status === 'arrived') {
      after.done = true;
    } else {
      if (prefs.platform && view.hasLive) {
        const { from, to } = view;
        if (view.status === 'upcoming' && from.platform && from.platform !== before.platformFrom) {
          const platform = from.platform;
          alert('platform', platformText(platform, from.name, before.platformFrom !== null), (n) => (n.platformFrom = platform));
        }
        if (view.status === 'running' && to.platform && to.platform !== before.platformTo) {
          const platform = to.platform;
          alert('platform', platformText(platform, to.name, before.platformTo !== null), (n) => (n.platformTo = platform));
        }
      }
      if (prefs.journey && view.hasLive && view.status === 'running' && !before.departed) {
        // Seen long after it happened (registered mid-journey, no data for a while): not news any more.
        if (now - view.departureMs <= DEPARTED_NOTICE_MS) alert('departed', departedText(view), (n) => (n.departed = true));
        else after.departed = true;
      }
      if (prefs.delays && view.hasLive) {
        const delay = Math.max(0, view.delayMinutes);
        if (Math.abs(delay - before.delay) >= DELAY_STEP_MINUTES) alert('delay', delayText(view), (n) => (n.delay = delay));
      }
      let arriving = false;
      if (prefs.arrival && view.status === 'running' && !before.arrival) {
        const left = view.arrivalMs - now;
        if (!before.approaching && left <= APPROACHING_NOTICE_MS) {
          // Already in the last 15 minutes: the arrival alert says it all.
          if (left > ARRIVAL_NOTICE_MS) alert('approaching', approachingText(view, now), (n) => (n.approaching = true));
          else after.approaching = true;
          arriving = true;
        }
        if (left <= ARRIVAL_NOTICE_MS) {
          alert('arrival', arrivalText(view, now), (n) => (n.arrival = true));
          arriving = true;
        }
      }
      if (prefs.journey && view.hasLive && view.status === 'running' && !before.nextStop && view.next?.code === view.to.code) {
        // On a journey of one leg "next stop" is the departure itself, and an arrival alert going out now covers it.
        const stops = train.stops;
        const toIndex = stops.indexOf(view.to);
        const oneLeg = toIndex > 0 && stops[toIndex - 1] === view.from;
        if (oneLeg || arriving) after.nextStop = true;
        else alert('nextStop', nextStopText(view, now), (n) => (n.nextStop = true));
      }
      if (prefs.chart && pnr !== null && !before.chart && view.status === 'upcoming') {
        const status = await this.chartStatus(pnr, view, now);
        // The booking may have been replaced on this trip while the lookup ran.
        if (status?.chartPrepared && this.currentPnr(device.token, key) === pnr) {
          alert('chart', chartText(status.passengers), (n) => (n.chart = true));
        }
      }
    }

    const payload = { trip: { trainNumber: trip.trainNumber, date: trip.date } };
    const gone = await this.sendAlerts(device, alerts, `${trip.trainNumber}-${trip.date}`, payload, trip, after, stats);
    if (gone) return;
    if (JSON.stringify(after) !== JSON.stringify(before)) this.saveNotified(device.token, key, after, pnr);
  }

  /**
   * Alerts about a friend's journey, by the level the user chose (see
   * `FriendAlertLevelSchema`). Kept apart from the user's own trips: its own
   * notified state, and a title that names the friend.
   */
  private async alertFriend(device: StoredDevice, key: string, train: Train, view: JourneyView, now: number, stats: TickStats): Promise<void> {
    const trip = device.friendTrips.find((candidate) => friendTripKey(candidate) === key);
    if (!trip) return;
    const { level, name } = trip;
    const basics = level === 'basics' || level === 'everything';
    const everything = level === 'everything';
    const before = trip.notified;
    const after: Notified = { ...before };
    const alerts: Alert[] = [];
    const alert = (kind: AlertKind, text: FriendAlertText, apply: (notified: Notified) => void) =>
      alerts.push({ kind, title: text.title.text, titleText: text.title, body: text.body, apply });

    if (view.status === 'cancelled') {
      if (basics && !before.cancelled) {
        alert('friendCancelled', friendCancelledText(name, train, trip.date), (n) => {
          n.cancelled = true;
          n.done = true;
        });
      } else after.done = true;
    } else if (view.status === 'arrived') {
      // Only a live reading says it really arrived; one seen long after is not news.
      if (!before.arrival && view.hasLive && now - view.arrivalMs <= FRIEND_ARRIVED_NOTICE_MS) {
        alert('friendArrived', friendArrivedText(name, train, view), (n) => {
          n.arrival = true;
          n.done = true;
        });
      } else after.done = true;
    } else {
      if (basics && view.hasLive && view.status === 'running' && !before.departed) {
        if (now - view.departureMs <= DEPARTED_NOTICE_MS) alert('friendDeparted', friendDepartedText(name, train, view), (n) => (n.departed = true));
        else after.departed = true;
      }
      if (basics && view.hasLive) {
        const delay = Math.max(0, view.delayMinutes);
        const due = everything
          ? Math.abs(delay - before.delay) >= DELAY_STEP_MINUTES
          : delay - before.delay >= FRIEND_DELAY_STEP_MINUTES;
        if (due) alert('friendDelay', friendDelayText(name, train, view), (n) => (n.delay = delay));
      }
      if (everything && view.hasLive && view.to.platform && view.to.platform !== before.platformTo) {
        const platform = view.to.platform;
        alert('friendPlatform', friendPlatformText(name, train, view, before.platformTo !== null), (n) => (n.platformTo = platform));
      }
      if (basics && view.status === 'running' && !before.approaching && view.arrivalMs - now <= FRIEND_APPROACHING_MS) {
        if (view.arrivalMs - now > FRIEND_APPROACHING_MIN_MS) {
          alert('friendApproaching', friendApproachingText(name, train, view, now), (n) => (n.approaching = true));
        } else after.approaching = true;
      }
    }

    const payload = {
      trip: { trainNumber: trip.trainNumber, date: trip.date },
      friend: { name: trip.name, friendID: trip.friendID },
    };
    const thread = `friend-${trip.friendID}-${trip.trainNumber}-${trip.date}`;
    const gone = await this.sendAlerts(device, alerts, thread, payload, trip, after, stats, { friendID: trip.friendID, friendName: trip.name });
    if (gone) return;
    if (JSON.stringify(after) !== JSON.stringify(before)) this.saveFriendNotified(device.token, key, after);
  }

  /**
   * Sends `alerts` to the device one by one, applying each to `after` once
   * APNs (or FCM) took it or refused it for good. Answers `true` when the
   * token is gone (the device is then removed and nothing more is saved).
   *
   * iOS gets `payload` beside `aps`. Android gets a data message with the same
   * ids flattened to strings: `kind`, `title`, `body`, `threadId`, the trip's
   * `trainNumber`, `date`, `fromCode`, `toCode`, and `friend` (`friendID`,
   * `friendName`) for a friend's trip.
   *
   * The body goes in the user's app language: iOS as `loc-key` and `loc-args`
   * (the app's `Localizable.strings`; an app without the key shows the key
   * filled with the values, the same English as `body`), Android as `bodyKey`
   * and `bodyArgs` (a JSON array). A friend's title likewise, as
   * `title-loc-key`/`title-loc-args` and `titleKey`/`titleArgs`.
   */
  private async sendAlerts(
    device: StoredDevice,
    alerts: Alert[],
    threadId: string,
    payload: Record<string, unknown>,
    trip: PushTrip,
    after: Notified,
    stats: TickStats,
    friend: Record<string, string> = {},
  ): Promise<boolean> {
    const now = this.clock.now();
    for (const { kind, title, titleText, body, apply } of alerts) {
      const subject = REPLACES[kind];
      const result =
        device.platform === 'android'
          ? await this.fcm.send({
              token: device.token,
              data: {
                kind,
                title,
                body: body.text,
                bodyKey: body.key,
                bodyArgs: JSON.stringify(body.args),
                ...(titleText ? { titleKey: titleText.key, titleArgs: JSON.stringify(titleText.args) } : {}),
                threadId,
                ...tripFields(trip),
                ...friend,
              },
            })
          : await this.sender.send({
              token: device.token,
              environment: device.environment,
              pushType: 'alert',
              topic: this.topic,
              priority: 10,
              expiresAt: now + (LASTING_ALERTS.has(kind) ? LASTING_ALERT_TTL_MS : ALERT_TTL_MS),
              ...(subject === undefined ? {} : { collapseId: collapseIdOf(threadId, subject) }),
              payload: { aps: { alert: apsAlert(title, titleText, body), sound: 'default', 'thread-id': threadId }, ...payload },
            });
      if (result.ok) stats.alerts += 1;
      else countFailure(stats, result);
      if (!result.ok && result.unregistered) {
        if (this.push.repository.devices.delete(device.token)) stats.removed += 1;
        this.push.repository.liveUpdates.delete(device.token);
        return true;
      }
      // A failure that may pass is tried again next tick; anything else is not repeated.
      if (!isTransient(result)) apply(after);
    }
    return false;
  }

  private currentPnr(token: string, key: string): string | null | undefined {
    return this.push.repository.devices.get(token)?.trips.find((candidate) => tripKey(candidate) === key)?.pnr;
  }

  /**
   * Writes a trip's notified state onto the current record (which an HTTP
   * update may have replaced meanwhile). `pnr` is the booking the alerts were
   * worked out for: when the trip now has another one, its own chart flag
   * (reset for the new booking) is kept.
   */
  private saveNotified(token: string, key: string, notified: Notified, pnr: string | null): void {
    const devices = this.push.repository.devices;
    const current = devices.get(token);
    const trip = current?.trips.find((candidate) => tripKey(candidate) === key);
    if (!current || !trip) return;
    trip.notified = trip.pnr === pnr ? notified : { ...notified, chart: trip.notified.chart };
    devices.put(current);
  }

  /** Writes a friend's trip's notified state onto the current record, as `saveNotified` does for own trips. */
  private saveFriendNotified(token: string, key: string, notified: Notified): void {
    const devices = this.push.repository.devices;
    const current = devices.get(token);
    const trip = current?.friendTrips.find((candidate) => friendTripKey(candidate) === key);
    if (!current || !trip) return;
    trip.notified = notified;
    devices.put(current);
  }

  /** PNR status for a chart alert: from 6 h before departure until departure, at most every 30 min per PNR. */
  private async chartStatus(pnr: string, view: JourneyView, now: number): Promise<PnrStatus | null> {
    if (now < view.departureMs - WATCH_LEAD_MS || now >= view.departureMs) return null;
    const last = this.pnrChecks.get(pnr);
    if (last && now - last.at < PNR_CHECK_MS) return last.status;
    // Shared by every device with this PNR, also while the lookup is under way. A failure is tried again in 30 min.
    const status = this.rail.getPnr(pnr).then(
      (result) => result.data,
      () => null,
    );
    this.pnrChecks.set(pnr, { at: now, status });
    return status;
  }

  // ---- Live Activities

  private async updateLiveActivity(activity: StoredLiveActivity, view: JourneyView, readingAt: number, now: number, stats: TickStats): Promise<void> {
    const state = contentStateOf(view, readingAt);
    const last = activity.lastSent;
    const ending = state.status === 'arrived' || state.status === 'cancelled';

    if (!ending && last && !shouldUpdate(last, state, readingAt)) return;

    const aps: Record<string, unknown> = {
      timestamp: seconds(now),
      event: ending ? 'end' : 'update',
      'content-state': state,
      'stale-date': seconds(now + (ending ? LIVE_ACTIVITY_DISMISS_MS : LIVE_ACTIVITY_STALE_MS)),
    };
    if (ending) aps['dismissal-date'] = seconds(now + LIVE_ACTIVITY_DISMISS_MS);

    const result = await this.sender.send({
      token: activity.token,
      environment: activity.environment,
      pushType: 'liveactivity',
      topic: `${this.topic}.push-type.liveactivity`,
      priority: ending || isImportant(last?.state ?? null, state, now) ? 10 : 5,
      // An update is stale after half an hour; the end must reach a phone that was off, or the card stays.
      expiresAt: now + (ending ? LASTING_ALERT_TTL_MS : LIVE_ACTIVITY_STALE_MS),
      payload: { aps },
    });
    if (result.ok) stats.liveActivityUpdates += 1;
    else countFailure(stats, result);

    const activities = this.push.repository.liveActivities;
    if (!result.ok && isTransient(result)) return;
    if (ending || (!result.ok && result.unregistered)) {
      if (activities.delete(activity.token)) stats.removed += 1;
      return;
    }
    const current = activities.get(activity.token);
    if (current && tripKey(current) === tripKey(activity)) activities.put({ ...current, lastSent: { readingAt, state } });
  }

  /**
   * Starts the trip's Live Activity by push (push-to-start), from 3 h before
   * the expected departure. Sent once: marked started after APNs takes it or
   * refuses it for good, or when the app already started one itself.
   */
  private async startLiveActivity(
    record: StoredStartToken,
    trip: StartTrip,
    train: Train,
    view: JourneyView,
    readingAt: number,
    now: number,
    alreadyRunning: boolean,
    stats: TickStats,
  ): Promise<void> {
    const key = tripKey(trip);
    if (alreadyRunning || view.status === 'arrived' || view.status === 'cancelled') {
      this.markStarted(record.token, key);
      return;
    }
    if (view.departureMs - now > START_LEAD_MS) return;

    const attributes: ActivityAttributes = {
      trainNumber: trip.trainNumber,
      trainName: train.name,
      date: trip.date,
      fromCode: view.from.code,
      toCode: view.to.code,
      fromName: view.from.name,
      toName: view.to.name,
    };
    const result = await this.sender.send({
      token: record.token,
      environment: record.environment,
      pushType: 'liveactivity',
      topic: `${this.topic}.push-type.liveactivity`,
      priority: 10,
      expiresAt: now + START_LEAD_MS,
      payload: {
        aps: {
          timestamp: seconds(now),
          event: 'start',
          'content-state': contentStateOf(view, readingAt),
          'attributes-type': ACTIVITY_ATTRIBUTES_TYPE,
          attributes,
          // A Live Activity's alert takes the template as a dictionary in place of the text.
          alert: { title: alertTitle(train), body: locDictionary(startText(view)) },
          // iOS 18 and later: give the new activity an update token (the app sends it to PUT /v1/live-activities/:token).
          'input-push-token': 1,
          'stale-date': seconds(now + LIVE_ACTIVITY_STALE_MS),
        },
      },
    });
    if (result.ok) stats.liveActivityStarts += 1;
    else countFailure(stats, result);
    if (!result.ok && isTransient(result)) return;
    if (!result.ok && result.unregistered) {
      if (this.push.repository.startTokens.delete(record.token)) stats.removed += 1;
      return;
    }
    this.markStarted(record.token, key);
  }

  // ---- Android Live Updates

  /**
   * The Android counterpart of a Live Activity update: an FCM data message
   * `kind: "live"` with the same content state (as a JSON string in `state`),
   * sent under the same rules (only when something shown changed; `end` once
   * the journey reaches `toCode` or is cancelled, after which the trip is
   * dropped).
   */
  private async sendLiveUpdate(token: string, key: string, view: JourneyView, readingAt: number, now: number, stats: TickStats): Promise<void> {
    const store = this.push.repository.liveUpdates;
    const trip = store.get(token)?.trips.find((candidate) => tripKey(candidate) === key);
    if (!trip) return;
    const state = contentStateOf(view, readingAt);
    const last = trip.lastSent;
    const ending = state.status === 'arrived' || state.status === 'cancelled';
    if (!ending && last && !shouldUpdate(last, state, readingAt)) return;

    const data: Record<string, string> = {
      kind: 'live',
      event: ending ? 'end' : 'update',
      state: JSON.stringify(state),
      ...tripFields(trip),
      timestamp: String(seconds(now)),
      staleDate: String(seconds(now + (ending ? LIVE_ACTIVITY_DISMISS_MS : LIVE_ACTIVITY_STALE_MS))),
    };
    if (ending) data.dismissalDate = String(seconds(now + LIVE_ACTIVITY_DISMISS_MS));
    const result = await this.fcm.send({
      token,
      data,
      collapseKey: `live-${trip.trainNumber}-${trip.date}-${trip.fromCode}-${trip.toCode}`,
      ttlSeconds: seconds(LIVE_ACTIVITY_STALE_MS),
    });
    if (result.ok) stats.liveActivityUpdates += 1;
    else countFailure(stats, result);

    if (!result.ok && isTransient(result)) return;
    if (!result.ok && result.unregistered) {
      // The FCM token is gone for every purpose: the device goes too.
      if (store.delete(token)) stats.removed += 1;
      if (this.push.repository.devices.delete(token)) stats.removed += 1;
      return;
    }
    if (ending) {
      if (this.dropLiveUpdate(token, key)) stats.removed += 1;
      return;
    }
    const current = store.get(token);
    const stored = current?.trips.find((candidate) => tripKey(candidate) === key);
    if (!current || !stored) return;
    stored.lastSent = { readingAt, state };
    store.put(current);
  }

  /** Removes one trip from a device's Live Updates (the record when it was the last). Answers whether it was there. */
  private dropLiveUpdate(token: string, key: string): boolean {
    const store = this.push.repository.liveUpdates;
    const current = store.get(token);
    if (!current || !current.trips.some((trip) => tripKey(trip) === key)) return false;
    const trips = current.trips.filter((trip) => tripKey(trip) !== key);
    if (trips.length === 0) store.delete(token);
    else store.put({ ...current, trips });
    return true;
  }

  private markStarted(token: string, key: string): void {
    const startTokens = this.push.repository.startTokens;
    const current = startTokens.get(token);
    const trip = current?.trips.find((candidate) => tripKey(candidate) === key);
    if (!current || !trip || trip.started) return;
    trip.started = true;
    startTokens.put(current);
  }

  private forgetOld(now: number): void {
    for (const [token, at] of this.validationTries) if (now - at > REVALIDATE_MS) this.validationTries.delete(token);
    for (const [pnr, check] of this.pnrChecks) if (now - check.at > PNR_CHECK_MS) this.pnrChecks.delete(pnr);
    for (const [key, entry] of this.runDelays) if (now - entry.at > 2 * WATCH_MAX_DELAY_MS) this.runDelays.delete(key);
    for (const [key, at] of this.runCheckedAt) if (now - at > 2 * WATCH_MAX_DELAY_MS) this.runCheckedAt.delete(key);
  }
}

/** An alert's `aps.alert`: the English, and the templates iOS shows in the app's language. */
function apsAlert(title: string, titleText: LocalizedText | undefined, body: LocalizedText): Record<string, unknown> {
  return {
    title,
    body: body.text,
    'loc-key': body.key,
    'loc-args': body.args,
    ...(titleText ? { 'title-loc-key': titleText.key, 'title-loc-args': titleText.args } : {}),
  };
}

const locDictionary = (text: LocalizedText): { 'loc-key': string; 'loc-args': string[] } => ({ 'loc-key': text.key, 'loc-args': text.args });

/** A trip's identity as FCM data fields. */
const tripFields = (trip: PushTrip): Record<string, string> => ({
  trainNumber: trip.trainNumber,
  date: trip.date,
  fromCode: trip.fromCode,
  toCode: trip.toCode,
});

/** Whether a Live Activity needs a new push: a key field changed, or a new reading changed anything shown. */
function shouldUpdate(last: { readingAt: number; state: ContentState }, state: ContentState, readingAt: number): boolean {
  const before = last.state;
  if (before.status !== state.status || before.platform !== state.platform || before.nextStopName !== state.nextStopName) return true;
  if (readingAt === last.readingAt) return false;
  const { updatedAt: _a, ...beforeShown } = before;
  const { updatedAt: _b, ...nowShown } = state;
  return JSON.stringify(beforeShown) !== JSON.stringify(nowShown);
}

/** Platform changes, big delay changes and the last 15 minutes before arrival go out at priority 10. */
function isImportant(before: ContentState | null, state: ContentState, now: number): boolean {
  if (state.platform !== null && before?.platform !== state.platform) return true;
  if (Math.abs(state.delayMinutes - (before?.delayMinutes ?? 0)) >= DELAY_STEP_MINUTES) return true;
  return state.status === 'running' && state.destinationArrival * 1000 - now <= ARRIVAL_NOTICE_MS;
}

async function inBatches(tasks: Array<() => Promise<void>>, size: number): Promise<void> {
  for (let index = 0; index < tasks.length; index += size) {
    await Promise.all(tasks.slice(index, index + size).map((task) => task()));
  }
}
