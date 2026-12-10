/** Pure logic for stop progress and delay maths. */
import type { LiveState, StopStatus } from './contract.js';
import type { LiveStopState } from './model.js';
import { MINUTE_MS } from './time.js';

/** Whole minutes between a scheduled and an actual/expected instant. Negative means early. */
export function delayMinutesBetween(scheduledMs: number, actualMs: number): number {
  return Math.round((actualMs - scheduledMs) / MINUTE_MS);
}

/** A scheduled instant pushed back by a delay; `null` stays `null`. */
export function applyDelay(scheduledMs: number | null, delayMinutes: number): number | null {
  return scheduledMs === null ? null : scheduledMs + delayMinutes * MINUTE_MS;
}

export interface StopTimes {
  arrivalMs: number | null;
  departureMs: number | null;
}

/**
 * Index of the stop the train is heading for (or standing at), judged only by
 * the clock; `null` once it has reached the last stop.
 *
 * A stop is behind the train when its departure has passed; the last stop is
 * behind when its arrival has passed. Stops without times never count as passed
 * on their own, but they are skipped when a later stop has been passed.
 */
export function nextStopIndexFromTimes(stops: readonly StopTimes[], nowMs: number): number | null {
  let lastPassed = -1;
  stops.forEach((stop, index) => {
    const isLast = index === stops.length - 1;
    const passedAt = isLast ? (stop.arrivalMs ?? stop.departureMs) : (stop.departureMs ?? stop.arrivalMs);
    if (passedAt !== null && passedAt <= nowMs) lastPassed = index;
  });
  const next = lastPassed + 1;
  return next >= stops.length ? null : next;
}

export interface LiveProgress {
  status: LiveState;
  /** Per-stop live states, aligned with the stops; `null` where nothing is known. */
  stopStates: readonly (LiveStopState | null)[];
  /** Index of the stop the provider names as next, if it named one we know. */
  hintedNextIndex: number | null;
}

/**
 * Index of the next stop given live data, falling back to the clock-based
 * answer. `null` means the train has arrived.
 */
export function nextStopIndexFromLive(count: number, live: LiveProgress, timeBasedIndex: number | null): number | null {
  if (count === 0) return null;
  if (live.status === 'arrived') return null;
  if (live.status === 'not_started' || live.status === 'cancelled') return 0;

  const last = count - 1;
  let index: number;
  if (live.stopStates.some((state) => state !== null)) {
    index = live.stopStates.lastIndexOf('departed') + 1;
  } else if (live.hintedNextIndex !== null) {
    index = live.hintedNextIndex;
  } else {
    // The provider says "running", so the train cannot have arrived yet.
    index = timeBasedIndex ?? last;
  }
  // A stop the train will not serve (diverted or cancelled) is never "next".
  while (index < last && live.stopStates[index] === 'skipped') index += 1;
  return Math.min(Math.max(index, 0), last);
}

/**
 * Statuses for `count` stops: everything before `nextIndex` is departed, that
 * stop is next, the rest are upcoming. `null` marks every stop departed, so
 * exactly one stop is "next" unless the train has arrived.
 */
export function stopStatuses(count: number, nextIndex: number | null): StopStatus[] {
  return Array.from({ length: count }, (_, index): StopStatus => {
    if (nextIndex === null || index < nextIndex) return 'departed';
    return index === nextIndex ? 'next' : 'upcoming';
  });
}
