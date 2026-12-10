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
 *
 * What was sent is stored with each registration, so a restart never repeats
 * an alert, and a Live Activity is updated only when its content changes.
 */
import type { PnrStatus, Train } from '../domain/contract.js';
import type { Timetable } from '../domain/model.js';
import { runsOn } from '../domain/refresh.js';
import { HOUR_MS, MINUTE_MS, addDays, istDateOf, type Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import type { RailService } from '../services/RailService.js';
import type { PushResult, PushSender } from './ApnsSender.js';
import {
  WATCH_LEAD_MS,
  WATCH_MAX_DELAY_MS,
  WATCH_TAIL_MS,
  alertTitle,
  arrivalText,
  cancelledText,
  chartText,
  contentStateOf,
  delayText,
  inWatchWindow,
  platformText,
  scheduledJourney,
  viewJourney,
  type JourneyView,
} from './journey.js';
import { runKey, tripKey, type ContentState, type Notified, type StoredDevice, type StoredLiveActivity } from './model.js';
import type { PushService } from './PushService.js';

export const TICK_MS = MINUTE_MS;
/** A change of delay by this much is announced (also the first delay this large). */
export const DELAY_STEP_MINUTES = 15;
export const ARRIVAL_NOTICE_MS = 15 * MINUTE_MS;
export const PNR_CHECK_MS = 30 * MINUTE_MS;
/** How often a run whose trips all depart more than `FAR_DEPARTURE_MS` from now is read. */
export const FAR_CHECK_MS = 15 * MINUTE_MS;
export const FAR_DEPARTURE_MS = 2 * HOUR_MS;
const LIVE_ACTIVITY_STALE_MS = 30 * MINUTE_MS;
const LIVE_ACTIVITY_DISMISS_MS = 15 * MINUTE_MS;
const SEND_CONCURRENCY = 10;

export interface PushWatcherOptions {
  rail: RailService;
  push: PushService;
  sender: PushSender;
  clock: Clock;
  logger?: Logger;
  /** Bundle ID; alerts go to it, Live Activity updates to `<topic>.push-type.liveactivity`. */
  topic: string;
  tickMs?: number;
}

export interface TickStats {
  runs: number;
  alerts: number;
  liveActivityUpdates: number;
  failed: number;
  removed: number;
}

interface RunWork {
  trainNumber: string;
  date: string;
  /** Device token and trip key of every device trip on this run. */
  deviceTrips: Array<{ token: string; key: string }>;
  activities: string[];
}

/** Failures worth trying again on the next tick. */
const isTransient = (result: PushResult): boolean => !result.ok && (result.status === 0 || result.status === 429 || result.status >= 500);

const seconds = (ms: number): number => Math.floor(ms / 1000);

export class PushWatcher {
  private readonly rail: RailService;
  private readonly push: PushService;
  private readonly sender: PushSender;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly topic: string;
  private readonly tickMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private announcedDisabled = false;
  /** Last delay seen per run, to know how long a late run stays in its window. */
  private readonly runDelays = new Map<string, { delay: number; at: number }>();
  /** When each run was last read. */
  private readonly runCheckedAt = new Map<string, number>();
  /** Last PNR lookup per PNR, shared by every device with it. */
  private readonly pnrChecks = new Map<string, { at: number; status: Promise<PnrStatus | null> }>();

  constructor(options: PushWatcherOptions) {
    this.rail = options.rail;
    this.push = options.push;
    this.sender = options.sender;
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.topic = options.topic;
    this.tickMs = options.tickMs ?? TICK_MS;
  }

  /** Starts ticking. Without APNs settings nothing is watched (registrations are still stored). */
  start(): void {
    if (this.timer) return;
    if (!this.sender.enabled) {
      if (this.announcedDisabled) return;
      this.announcedDisabled = true;
      this.logger.info({}, 'push notifications disabled: APNS_KEY_ID and APNS_PRIVATE_KEY are not set');
      return;
    }
    this.timer = setInterval(() => {
      this.tick().catch((error: unknown) => this.logger.error({ err: (error as Error).message }, 'push tick failed'));
    }, this.tickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.sender.close();
  }

  /** One pass over every registration. Overlapping calls return at once. */
  async tick(): Promise<TickStats> {
    const stats: TickStats = { runs: 0, alerts: 0, liveActivityUpdates: 0, failed: 0, removed: 0 };
    if (!this.sender.enabled || this.running) return stats;
    this.running = true;
    try {
      const now = this.clock.now();
      stats.removed += this.push.removeExpired();
      this.forgetOld(now);
      for (const run of this.collectRuns(now).values()) {
        await this.watchRun(run, now, stats);
      }
      if (stats.alerts + stats.liveActivityUpdates + stats.failed + stats.removed > 0) {
        this.logger.info({ ...stats }, 'push tick');
      }
      return stats;
    } finally {
      this.running = false;
    }
  }

  /** Runs near today that some registration cares about. */
  private collectRuns(now: number): Map<string, RunWork> {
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
        work = { trainNumber, date, deviceTrips: [], activities: [] };
        runs.set(key, work);
      }
      return work;
    };
    for (const device of this.push.repository.devices.list()) {
      const { platform, delays, chart, arrival } = device.prefs;
      if (!platform && !delays && !chart && !arrival) continue;
      for (const trip of device.trips) {
        if (trip.notified.done || !near(trip.date)) continue;
        if (!platform && !delays && !arrival && trip.pnr === null) continue;
        workFor(trip.trainNumber, trip.date).deviceTrips.push({ token: device.token, key: tripKey(trip) });
      }
    }
    for (const activity of this.push.repository.liveActivities.list()) {
      if (near(activity.date)) workFor(activity.trainNumber, activity.date).activities.push(activity.token);
    }
    return runs;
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
    if (deviceTrips.length === 0 && liveActivities.length === 0) return;

    // Far from departure, a run is read less often.
    const departures = [...deviceTrips.map(({ trip }) => trip), ...liveActivities]
      .map((trip) => scheduledJourney(timetable, trip)?.departure ?? now)
      .filter((departure) => departure - now <= FAR_DEPARTURE_MS);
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
    for (const activity of liveActivities) {
      const view = viewJourney(train, activity, now);
      if (!view) continue;
      pushes.push(() => this.updateLiveActivity(activity, view, readingAt, now, stats));
    }
    await inBatches(pushes, SEND_CONCURRENCY);
  }

  private windowPassed(timetable: Timetable, trip: StoredLiveActivity, now: number, known: number | undefined): boolean {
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
    const before = trip.notified;
    const after: Notified = { ...before };
    const alerts: Array<{ body: string; apply: (notified: Notified) => void }> = [];
    const alert = (body: string, apply: (notified: Notified) => void) => alerts.push({ body, apply });

    if (view.status === 'cancelled') {
      if (prefs.delays && !before.cancelled) alert(cancelledText(trip.date), (n) => (n.cancelled = true));
      after.done = true;
    } else if (view.status === 'arrived') {
      after.done = true;
    } else {
      if (prefs.platform && view.hasLive) {
        const { from, to } = view;
        if (view.status === 'upcoming' && from.platform && from.platform !== before.platformFrom) {
          const platform = from.platform;
          alert(platformText(platform, from.name, before.platformFrom !== null), (n) => (n.platformFrom = platform));
        }
        if (view.status === 'running' && to.platform && to.platform !== before.platformTo) {
          const platform = to.platform;
          alert(platformText(platform, to.name, before.platformTo !== null), (n) => (n.platformTo = platform));
        }
      }
      if (prefs.delays && view.hasLive) {
        const delay = Math.max(0, view.delayMinutes);
        if (Math.abs(delay - before.delay) >= DELAY_STEP_MINUTES) alert(delayText(view), (n) => (n.delay = delay));
      }
      if (prefs.arrival && view.status === 'running' && !before.arrival && view.arrivalMs - now <= ARRIVAL_NOTICE_MS) {
        alert(arrivalText(view, now), (n) => (n.arrival = true));
      }
      if (prefs.chart && trip.pnr !== null && !before.chart && view.status === 'upcoming') {
        const status = await this.chartStatus(trip.pnr, view, now);
        if (status?.chartPrepared) alert(chartText(status.passengers), (n) => (n.chart = true));
      }
    }

    let gone = false;
    for (const { body, apply } of alerts) {
      const result = await this.sender.send({
        token: device.token,
        environment: device.environment,
        pushType: 'alert',
        topic: this.topic,
        priority: 10,
        payload: {
          aps: { alert: { title: alertTitle(train), body }, sound: 'default', 'thread-id': `${trip.trainNumber}-${trip.date}` },
          trip: { trainNumber: trip.trainNumber, date: trip.date },
        },
      });
      if (result.ok) stats.alerts += 1;
      else stats.failed += 1;
      if (!result.ok && result.unregistered) {
        gone = true;
        break;
      }
      // A failure that may pass is tried again next tick; anything else is not repeated.
      if (!isTransient(result)) apply(after);
    }

    if (gone) {
      if (this.push.repository.devices.delete(device.token)) stats.removed += 1;
      return;
    }
    if (JSON.stringify(after) !== JSON.stringify(before)) this.saveNotified(device.token, key, after);
  }

  /** Writes a trip's notified state onto the current record (which an HTTP update may have replaced meanwhile). */
  private saveNotified(token: string, key: string, notified: Notified): void {
    const devices = this.push.repository.devices;
    const current = devices.get(token);
    const trip = current?.trips.find((candidate) => tripKey(candidate) === key);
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
      payload: { aps },
    });
    if (result.ok) stats.liveActivityUpdates += 1;
    else stats.failed += 1;

    const activities = this.push.repository.liveActivities;
    if (!result.ok && isTransient(result)) return;
    if (ending || (!result.ok && result.unregistered)) {
      if (activities.delete(activity.token)) stats.removed += 1;
      return;
    }
    const current = activities.get(activity.token);
    if (current && tripKey(current) === tripKey(activity)) activities.put({ ...current, lastSent: { readingAt, state } });
  }

  private forgetOld(now: number): void {
    for (const [pnr, check] of this.pnrChecks) if (now - check.at > PNR_CHECK_MS) this.pnrChecks.delete(pnr);
    for (const [key, entry] of this.runDelays) if (now - entry.at > 2 * WATCH_MAX_DELAY_MS) this.runDelays.delete(key);
    for (const [key, at] of this.runCheckedAt) if (now - at > 2 * WATCH_MAX_DELAY_MS) this.runCheckedAt.delete(key);
  }
}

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
