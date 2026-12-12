/**
 * Anonymous daily counts of app clients, for the admin dashboard: how many
 * phones used the API each IST day, split by platform and app build.
 *
 * A client is the IP address plus platform and build, hashed with a salt
 * that is replaced every day. Only today's salted hashes are kept (to count
 * each client once), so nothing can be linked from one day to the next and
 * no address is ever stored. Past days keep only their counts.
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { istDateOf } from '../domain/time.js';
import type { Clock } from '../domain/time.js';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';

export type ClientPlatform = 'ios' | 'android' | 'other';

/** Days of counts kept on disk. */
export const USAGE_KEEP_DAYS = 120;
const SAVE_EVERY_MS = 5 * 60_000;

/**
 * Platform and build from a User-Agent. iOS sends the default
 * `<App>/<build> CFNetwork/... Darwin/...` (the widgets send their own app
 * name with the same build); Android's HTTP stacks name Android or Dalvik.
 */
export function clientOf(userAgent: string | undefined): { platform: ClientPlatform; build: string | null } {
  const ua = userAgent ?? '';
  const build = /^[A-Za-z]+\/([0-9][0-9.]*)\b/.exec(ua)?.[1] ?? null;
  if (/CFNetwork|Darwin/.test(ua)) return { platform: 'ios', build };
  if (/Android|Dalvik|okhttp|ktor/i.test(ua)) return { platform: 'android', build: /Trainy\/([0-9][0-9.]*)/.exec(ua)?.[1] ?? null };
  return { platform: 'other', build: null };
}

/** The address without a port (Azure's front end can append one). */
export function bareAddress(ip: string): string {
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  if (v4?.[1]) return v4[1];
  const v6 = /^\[([^\]]+)\]:\d+$/.exec(ip);
  return v6?.[1] ?? ip;
}

const CountsSchema = z.record(z.string(), z.number().int().nonnegative());
const DayUsageSchema = z.object({
  /** Distinct app clients (iOS and Android; other callers are left out). */
  clients: z.number().int().nonnegative(),
  /** Every API request counted, from any caller. */
  requests: z.number().int().nonnegative(),
  /** Distinct clients per platform, `other` included. */
  platforms: CountsSchema,
  /** Distinct clients per `platform build`, e.g. `ios 9`. */
  builds: CountsSchema,
});
export type DayUsage = z.infer<typeof DayUsageSchema>;

const UsageFileSchema = z.object({
  days: z.record(z.string(), DayUsageSchema),
  today: z.object({ date: z.string(), salt: z.string(), seen: z.array(z.string()) }).nullable(),
});
type UsageFile = z.infer<typeof UsageFileSchema>;

const emptyDay = (): DayUsage => ({ clients: 0, requests: 0, platforms: {}, builds: {} });

export class UsageTracker {
  private days: Record<string, DayUsage> = {};
  private today: { date: string; salt: string; seen: Set<string> } | null = null;
  private dirty = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly options: { path?: string; clock: Clock }) {
    if (!options.path) return;
    const parsed = UsageFileSchema.safeParse(readJsonFile(options.path));
    if (!parsed.success) return;
    this.days = parsed.data.days;
    const today = parsed.data.today;
    if (today) this.today = { date: today.date, salt: today.salt, seen: new Set(today.seen) };
  }

  /** Counts one API request. */
  record(ip: string, userAgent: string | undefined): void {
    const date = istDateOf(this.options.clock.now());
    if (this.today?.date !== date) {
      this.today = { date, salt: randomBytes(16).toString('hex'), seen: new Set() };
      this.prune(date);
    }
    const day = (this.days[date] ??= emptyDay());
    day.requests += 1;
    this.dirty = true;

    const { platform, build } = clientOf(userAgent);
    const key = createHash('sha256')
      .update(`${this.today.salt}|${bareAddress(ip)}|${platform}|${build ?? ''}`)
      .digest('hex')
      .slice(0, 20);
    if (this.today.seen.has(key)) return;
    this.today.seen.add(key);
    day.platforms[platform] = (day.platforms[platform] ?? 0) + 1;
    if (platform === 'other') return;
    day.clients += 1;
    const buildKey = `${platform} ${build ?? 'unknown'}`;
    day.builds[buildKey] = (day.builds[buildKey] ?? 0) + 1;
  }

  /** Counts per IST date, oldest first. */
  snapshot(): Record<string, DayUsage> {
    return structuredClone(this.days);
  }

  start(): void {
    if (this.timer || !this.options.path) return;
    this.timer = setInterval(() => this.save(), SAVE_EVERY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.save();
  }

  save(): void {
    if (!this.dirty || !this.options.path) return;
    const file: UsageFile = {
      days: this.days,
      today: this.today ? { date: this.today.date, salt: this.today.salt, seen: [...this.today.seen] } : null,
    };
    writeJsonFile(this.options.path, file, { compact: true });
    this.dirty = false;
  }

  private prune(today: string): void {
    const dates = Object.keys(this.days).sort();
    const cutoff = dates.length - (USAGE_KEEP_DAYS - 1);
    for (const date of dates.slice(0, Math.max(0, cutoff))) if (date < today) delete this.days[date];
  }
}
