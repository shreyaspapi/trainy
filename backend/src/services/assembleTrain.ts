/**
 * Merges the four things known about a train (timetable, track geometry, live
 * snapshot, formation) into the contract's train payload. Pure: no I/O, the
 * current time is passed in.
 */
import type { LonLat, Train, TrainLive, TrainStop } from '../domain/contract.js';
import { thinRoute } from '../domain/geo.js';
import { resolveLiveStops } from '../domain/liveStops.js';
import { passingByStop } from '../domain/passing.js';
import { projectLive } from '../domain/projection.js';
import type { LiveSnapshot, LiveStopUpdate, Timetable } from '../domain/model.js';
import { applyDelay, nextStopIndexFromLive, nextStopIndexFromTimes, stopStatuses } from '../domain/stops.js';
import { dayOfOffset, offsetToMs, parseIsoToMs, toIstIso } from '../domain/time.js';

/** More points than this add nothing on a phone map. */
export const MAX_ROUTE_POINTS = 500;

export interface AssembleTrainInput {
  timetable: Timetable;
  /** Journey start date at the origin, `YYYY-MM-DD`. */
  date: string;
  /** Live snapshot of that run, or `null` when there is none. */
  live: LiveSnapshot | null;
  /** Track geometry; when it has fewer than two points the stop coordinates are used. */
  geometry: readonly LonLat[];
  formation: readonly string[];
  nowMs: number;
  /** When the live snapshot was fetched; used when it carries no timestamp of its own. */
  liveFetchedAtMs: number;
}

/** When the reading behind a snapshot was taken: its own timestamp, else when it was fetched. */
export function readingTimeOf(live: LiveSnapshot, fetchedAtMs: number): number {
  const own = parseIsoToMs(live.updatedAt);
  return own !== null && own <= fetchedAtMs ? own : fetchedAtMs;
}

const iso = (ms: number | null): string | null => (ms === null ? null : toIstIso(ms));

export function assembleTrain(input: AssembleTrainInput): Train {
  const { timetable, date, nowMs } = input;
  // Providers that name live stops without codes get them matched to the timetable first,
  // then the reading is carried forward to now.
  const live = input.live
    ? projectLive({
        timetable,
        date,
        live: resolveLiveStops(timetable, input.live),
        readingAtMs: readingTimeOf(input.live, input.liveFetchedAtMs),
        nowMs,
        geometry: input.geometry,
      })
    : null;
  const count = timetable.stops.length;
  const updates = new Map<string, LiveStopUpdate>();
  for (const update of live?.stops ?? []) {
    if (update.code !== null && !updates.has(update.code)) updates.set(update.code, update);
  }

  // Pass 1: scheduled times, and expected times from what is known per stop.
  const drafts = timetable.stops.map((stop) => {
    const update = updates.get(stop.code) ?? null;
    const scheduledArrivalMs = stop.arrivalOffsetMinutes === null ? null : offsetToMs(date, stop.arrivalOffsetMinutes);
    const scheduledDepartureMs = stop.departureOffsetMinutes === null ? null : offsetToMs(date, stop.departureOffsetMinutes);
    return { stop, update, scheduledArrivalMs, scheduledDepartureMs, ownDelay: update?.delayMinutes ?? null };
  });

  const expectedOf = (draft: (typeof drafts)[number], delay: number) => ({
    arrivalMs:
      draft.scheduledArrivalMs === null
        ? null
        : (parseIsoToMs(draft.update?.expectedArrival) ?? applyDelay(draft.scheduledArrivalMs, delay)),
    departureMs:
      draft.scheduledDepartureMs === null
        ? null
        : (parseIsoToMs(draft.update?.expectedDeparture) ?? applyDelay(draft.scheduledDepartureMs, delay)),
  });

  // Where is the train? Live data decides when present, the clock otherwise.
  const timeBasedIndex = nextStopIndexFromTimes(
    drafts.map((draft) => expectedOf(draft, draft.ownDelay ?? 0)),
    nowMs,
  );
  const hintedNextIndex = live?.nextStationCode
    ? timetable.stops.findIndex((stop) => stop.code === live.nextStationCode)
    : -1;
  const nextIndex = live
    ? nextStopIndexFromLive(
        count,
        {
          status: live.status,
          stopStates: drafts.map((draft) => draft.update?.state ?? null),
          hintedNextIndex: hintedNextIndex >= 0 ? hintedNextIndex : null,
        },
        timeBasedIndex,
      )
    : timeBasedIndex;
  const statuses = stopStatuses(count, nextIndex);

  // Pass 2: stops ahead of a running train inherit its current delay unless they have their own.
  const runningDelay = live?.status === 'running' ? (live.delayMinutes ?? 0) : 0;
  const expectedTimes = drafts.map((draft, index) => {
    const ahead = nextIndex !== null && index >= nextIndex;
    const delay = draft.ownDelay ?? (ahead ? runningDelay : 0);
    return { delay, ...expectedOf(draft, delay) };
  });

  // Stations without a stop between each stop and the next, placed against the train.
  const nextCode = nextIndex === null ? null : (timetable.stops[nextIndex]?.code ?? null);
  const passing = passingByStop({
    stops: timetable.stops,
    scheduled: drafts.map((draft) => ({ arrivalMs: draft.scheduledArrivalMs, departureMs: draft.scheduledDepartureMs })),
    delays: expectedTimes.map((times) => times.delay),
    nextIndex,
    atNextStop: nextCode !== null && updates.get(nextCode)?.state === 'at_station',
    location: live?.location ?? null,
    readingAtMs: input.live ? readingTimeOf(input.live, input.liveFetchedAtMs) : null,
    nowMs,
  });

  const stops = drafts.map((draft, index): TrainStop => {
    const { delay, ...expected } = expectedTimes[index]!;
    const { stop } = draft;
    return {
      code: stop.code,
      name: stop.name,
      lat: stop.lat,
      lon: stop.lon,
      distanceKm: stop.distanceKm,
      day: dayOfOffset(stop.departureOffsetMinutes ?? stop.arrivalOffsetMinutes ?? 0),
      scheduledArrival: iso(draft.scheduledArrivalMs),
      scheduledDeparture: iso(draft.scheduledDepartureMs),
      expectedArrival: iso(expected.arrivalMs),
      expectedDeparture: iso(expected.departureMs),
      delayMinutes: delay,
      platform: draft.update?.platform ?? stop.platform,
      status: statuses[index] ?? 'upcoming',
      passing: passing[index] ?? [],
    };
  });

  const first = timetable.stops[0];
  const last = timetable.stops[count - 1];
  const startOffset = first?.departureOffsetMinutes ?? first?.arrivalOffsetMinutes ?? 0;
  const endOffset = last?.arrivalOffsetMinutes ?? last?.departureOffsetMinutes ?? startOffset;

  const stopCoordinates = timetable.stops
    .filter((stop) => stop.lat !== null && stop.lon !== null)
    .map((stop): LonLat => [stop.lon as number, stop.lat as number]);

  return {
    number: timetable.number,
    name: timetable.name,
    date,
    from: timetable.from,
    to: timetable.to,
    distanceKm: timetable.distanceKm ?? last?.distanceKm ?? null,
    durationMinutes: timetable.durationMinutes ?? Math.max(0, endOffset - startOffset),
    stops,
    route: thinRoute(input.geometry.length >= 2 ? input.geometry : stopCoordinates, MAX_ROUTE_POINTS),
    live: live ? assembleLive(live, stops, nextIndex, lastServedIndex(timetable, updates), input.liveFetchedAtMs) : null,
    formation: [...input.formation],
  };
}

/** The last stop the run calls at: the timetable's last unless the reading marks it skipped. */
function lastServedIndex(timetable: Timetable, updates: ReadonlyMap<string, LiveStopUpdate>): number {
  let index = timetable.stops.length - 1;
  while (index > 0 && updates.get(timetable.stops[index]!.code)?.state === 'skipped') index -= 1;
  return index;
}

function assembleLive(
  live: LiveSnapshot,
  stops: readonly TrainStop[],
  nextIndex: number | null,
  endIndex: number,
  liveFetchedAtMs: number,
): TrainLive {
  const origin = stops[0]!;
  // Where the run ends, which is short of the timetable's last stop when that one is skipped.
  const terminus = stops[endIndex] ?? stops[stops.length - 1]!;
  // The codes always name stops of this response, so the app can match them:
  // "next" is the stop marked next, "last" the one before it; both are the terminus once arrived.
  const done = nextIndex === null || nextIndex > endIndex;
  const next = done ? terminus : (stops[nextIndex] ?? terminus);
  const previous = done ? terminus : (stops[nextIndex - 1] ?? origin);

  // Without a reported position the train is drawn at the last station it is known to be at.
  const anchor = live.status === 'arrived' ? terminus : live.status === 'running' ? previous : origin;
  const hasPosition = live.lat !== null && live.lon !== null;

  const fallbackDescription: Record<LiveSnapshot['status'], string> = {
    running: `Between ${previous.name} and ${next.name}`,
    not_started: `Yet to depart ${origin.name}`,
    arrived: `Arrived at ${terminus.name}`,
    cancelled: 'Cancelled',
  };

  return {
    status: live.status,
    lat: hasPosition ? live.lat : anchor.lat,
    lon: hasPosition ? live.lon : anchor.lon,
    speedKmh: live.speedKmh,
    delayMinutes: live.delayMinutes ?? 0,
    lastStationCode: previous.code,
    nextStationCode: next.code,
    description: live.description ?? fallbackDescription[live.status],
    updatedAt: live.updatedAt ?? toIstIso(liveFetchedAtMs),
    estimated: (live.estimated ?? false) || (live.status === 'running' && !hasPosition),
  };
}
