/**
 * Time helpers. Everything Trainy shows is Indian Standard Time, a fixed
 * +05:30 offset with no daylight saving, so plain arithmetic is exact.
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const IST_OFFSET_MINUTES = 330;

const IST_OFFSET_MS = IST_OFFSET_MINUTES * MINUTE_MS;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_PATTERN = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

/** Source of "now" in epoch milliseconds. Injected everywhere so tests are deterministic. */
export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/** Shifts an instant so that the UTC getters of the result read as IST wall-clock fields. */
const istFields = (epochMs: number): Date => new Date(epochMs + IST_OFFSET_MS);

/** `2026-12-09T17:00:00+05:30` for the given instant (sub-second precision is dropped). */
export function toIstIso(epochMs: number): string {
  const d = istFields(epochMs);
  return (
    `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`
  );
}

/** Calendar date in IST (`YYYY-MM-DD`) of the given instant. */
export function istDateOf(epochMs: number): string {
  const d = istFields(epochMs);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Calendar month in IST (`YYYY-MM`) of the given instant. */
export function istMonthKey(epochMs: number): string {
  return istDateOf(epochMs).slice(0, 7);
}

/** Minutes since IST midnight (0..1439) of the given instant. */
export function istMinuteOfDay(epochMs: number): number {
  const d = istFields(epochMs);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** True for a real calendar date written as `YYYY-MM-DD` (rejects `2026-02-30`). */
export function isValidDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Epoch milliseconds of 00:00 IST on the given date. */
export function istMidnightMs(date: string): number {
  const match = DATE_PATTERN.exec(date);
  if (!match || !isValidDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - IST_OFFSET_MS;
}

/** The date `days` days after (or before, when negative) the given date. */
export function addDays(date: string, days: number): string {
  return istDateOf(istMidnightMs(date) + days * DAY_MS);
}

/** Parses `HH:MM` (or `HH:MM:SS`) into minutes since midnight; `null` when absent or malformed. */
export function parseClockTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = CLOCK_PATTERN.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Instant of a timetable offset. Offsets are minutes after 00:00 IST of the
 * journey start date, so day 2 at 08:32 is `1440 + 512`.
 */
export function offsetToMs(date: string, offsetMinutes: number): number {
  return istMidnightMs(date) + offsetMinutes * MINUTE_MS;
}

/** Journey day (1 = start day) that a timetable offset falls on. */
export function dayOfOffset(offsetMinutes: number): number {
  return Math.floor(offsetMinutes / 1440) + 1;
}

/** Parses any ISO 8601 timestamp into epoch milliseconds; `null` when absent or unparseable. */
export function parseIsoToMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Re-expresses any ISO 8601 timestamp with the `+05:30` offset; `null` when absent or unparseable. */
export function normaliseToIstIso(value: string | null | undefined): string | null {
  const ms = parseIsoToMs(value);
  return ms === null ? null : toIstIso(ms);
}

export function floorToMinute(epochMs: number): number {
  return Math.floor(epochMs / MINUTE_MS) * MINUTE_MS;
}
