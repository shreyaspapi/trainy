/**
 * The numbers behind the admin dashboard, worked out from what the server
 * already stores. Counts and dates only: no tokens, no Apple IDs, no PNRs.
 * Share names are included because they are the names people chose to show
 * their friends. Signed-in accounts are listed by the name they typed into
 * the app, with dates and counts, so the owner can see who has signed up.
 */
import type { StoredAccount } from '../accounts/AccountRepository.js';
import type { StoredShare } from '../domain/contract.js';
import { istDateOf, toIstIso } from '../domain/time.js';
import type { ProviderStatus } from '../providers/router/ProviderRouter.js';
import type { StoredDevice } from '../push/model.js';
import { isShareExpired } from '../shares/ShareService.js';
import type { DayUsage } from './UsageTracker.js';

/** Days in the daily series. */
export const ADMIN_DAYS = 30;
/** Most accounts listed by name. */
export const ADMIN_ACCOUNT_ROWS = 200;
const DAY_MS = 24 * 60 * 60_000;

export interface AdminStatsInput {
  now: number;
  accounts: StoredAccount[];
  devices: StoredDevice[];
  liveActivities: number;
  startTokens: number;
  liveUpdates: number;
  shares: StoredShare[];
  usage: Record<string, DayUsage>;
  providers: ProviderStatus[];
  /** The Sign in with Apple client the Android app uses (the Services ID); other accounts signed in on iPhone. */
  androidClientId?: string;
}

export interface AdminDay {
  date: string;
  newAccounts: number;
  newDevices: number;
  newShares: number;
  /** Distinct app clients that used the API that day (iOS + Android). */
  clients: number;
  ios: number;
  android: number;
  requests: number;
}

export interface AdminStats {
  generatedAt: string;
  totals: {
    accounts: number;
    devices: number;
    iosDevices: number;
    androidDevices: number;
    validatedDevices: number;
    liveActivities: number;
    startTokens: number;
    liveUpdates: number;
    shares: number;
    activeShares: number;
    sharesWithPassport: number;
    followers: number;
  };
  active: {
    accounts1d: number;
    accounts7d: number;
    devices1d: number;
    devices7d: number;
    clientsToday: number;
    clientsYesterday: number;
    /** Highest daily client count in the last 7 days. */
    clientsPeak7d: number;
    /** Days with any usage recorded (the counter started in December 2026). */
    trackedDays: number;
  };
  daily: AdminDay[];
  /** Distinct clients per build over the last 7 days, summed per day. */
  builds: Array<{ build: string; clients: number }>;
  recentShares: Array<{ name: string; createdAt: string; updatedAt: string; trips: number; followers: number; passport: boolean }>;
  recentDevices: Array<{ platform: string; createdAt: string; updatedAt: string; trips: number; friendTrips: number; validated: boolean }>;
  /** Signed-in accounts, newest first, at most `ADMIN_ACCOUNT_ROWS`. `name` is empty until the app first saves its data. */
  accounts: AdminAccount[];
  providers: ProviderStatus[];
}

export interface AdminAccount {
  name: string;
  /** For answering support requests; empty when none was shared. */
  email: string;
  /** Where the account last signed in. */
  platform: 'ios' | 'android';
  createdAt: string;
  lastUsedAt: string;
  /** Trains followed now, journeys in the Passport, and friends followed. */
  trips: number;
  pastTrips: number;
  friends: number;
  sharing: boolean;
}

const dayOf = (iso: string): string => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso.slice(0, 10) : istDateOf(ms);
};
const within = (iso: string, now: number, ms: number): boolean => {
  const at = Date.parse(iso);
  return !Number.isNaN(at) && now - at <= ms;
};
const countBy = <T>(items: T[], date: (item: T) => string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(date(item), (counts.get(date(item)) ?? 0) + 1);
  return counts;
};
const latest = (a: { createdAt: string }, b: { createdAt: string }) => Date.parse(b.createdAt) - Date.parse(a.createdAt);

export function buildAdminStats(input: AdminStatsInput): AdminStats {
  const { now } = input;
  const lastUsed = (account: StoredAccount) =>
    account.sessions.reduce((max, session) => (session.lastUsedAt > max ? session.lastUsedAt : max), account.createdAt);

  const dates = Array.from({ length: ADMIN_DAYS }, (_, i) => istDateOf(now - (ADMIN_DAYS - 1 - i) * DAY_MS));
  const newAccounts = countBy(input.accounts, (a) => dayOf(a.createdAt));
  const newDevices = countBy(input.devices, (d) => dayOf(d.createdAt));
  const newShares = countBy(input.shares, (s) => dayOf(s.createdAt));
  const daily = dates.map((date): AdminDay => {
    const usage = input.usage[date];
    return {
      date,
      newAccounts: newAccounts.get(date) ?? 0,
      newDevices: newDevices.get(date) ?? 0,
      newShares: newShares.get(date) ?? 0,
      clients: usage?.clients ?? 0,
      ios: usage?.platforms.ios ?? 0,
      android: usage?.platforms.android ?? 0,
      requests: usage?.requests ?? 0,
    };
  });

  const last7 = dates.slice(-7);
  const builds = new Map<string, number>();
  for (const date of last7) {
    for (const [build, count] of Object.entries(input.usage[date]?.builds ?? {})) builds.set(build, (builds.get(build) ?? 0) + count);
  }

  const today = dates[dates.length - 1] ?? '';
  const yesterday = dates[dates.length - 2] ?? '';
  return {
    generatedAt: toIstIso(now),
    totals: {
      accounts: input.accounts.length,
      devices: input.devices.length,
      iosDevices: input.devices.filter((d) => d.platform === 'ios').length,
      androidDevices: input.devices.filter((d) => d.platform === 'android').length,
      validatedDevices: input.devices.filter((d) => d.validated).length,
      liveActivities: input.liveActivities,
      startTokens: input.startTokens,
      liveUpdates: input.liveUpdates,
      shares: input.shares.length,
      activeShares: input.shares.filter((s) => !isShareExpired(s, now)).length,
      sharesWithPassport: input.shares.filter((s) => s.passport).length,
      followers: input.shares.reduce((sum, s) => sum + (s.followers?.length ?? 0), 0),
    },
    active: {
      accounts1d: input.accounts.filter((a) => within(lastUsed(a), now, DAY_MS)).length,
      accounts7d: input.accounts.filter((a) => within(lastUsed(a), now, 7 * DAY_MS)).length,
      devices1d: input.devices.filter((d) => within(d.updatedAt, now, DAY_MS)).length,
      devices7d: input.devices.filter((d) => within(d.updatedAt, now, 7 * DAY_MS)).length,
      clientsToday: input.usage[today]?.clients ?? 0,
      clientsYesterday: input.usage[yesterday]?.clients ?? 0,
      clientsPeak7d: Math.max(0, ...last7.map((date) => input.usage[date]?.clients ?? 0)),
      trackedDays: Object.keys(input.usage).length,
    },
    daily,
    builds: [...builds].map(([build, clients]) => ({ build, clients })).sort((a, b) => b.clients - a.clients),
    recentShares: [...input.shares]
      .sort(latest)
      .slice(0, 10)
      .map((s) => ({
        name: s.name,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        trips: s.trips.length,
        followers: s.followers?.length ?? 0,
        passport: Boolean(s.passport),
      })),
    recentDevices: [...input.devices]
      .sort(latest)
      .slice(0, 10)
      .map((d) => ({
        platform: d.platform,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        trips: d.trips.length,
        friendTrips: d.friendTrips.length,
        validated: d.validated,
      })),
    accounts: [...input.accounts]
      .sort(latest)
      .slice(0, ADMIN_ACCOUNT_ROWS)
      .map((a) => ({
        name: a.data?.name.trim() ?? '',
        email: a.email ?? '',
        platform: input.androidClientId !== undefined && a.clientId === input.androidClientId ? 'android' : 'ios',
        createdAt: a.createdAt,
        lastUsedAt: lastUsed(a),
        trips: a.data?.savedTrips.length ?? 0,
        pastTrips: a.data?.pastTrips.length ?? 0,
        friends: a.data?.friendCodes.length ?? 0,
        sharing: Boolean(a.data?.myShare),
      })),
    providers: input.providers,
  };
}
