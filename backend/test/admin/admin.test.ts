import { describe, expect, it } from 'vitest';
import { buildAdminStats } from '../../src/admin/AdminStats.js';
import { UsageTracker, bareAddress, clientOf } from '../../src/admin/UsageTracker.js';
import { DAY, TestClock } from '../helpers.js';
import { createTestApp } from '../http/testApp.js';

const IOS = 'Trainy/9 CFNetwork/3826.500.62 Darwin/25.0.0';
const WIDGET = 'TrainyWidgets/9 CFNetwork/3826.500.62 Darwin/25.0.0';
const ANDROID = 'Dalvik/2.1.0 (Linux; U; Android 15; Pixel 9 Build/AP4A)';
const TOKEN = 'a'.repeat(40);

describe('client detection', () => {
  it('reads the platform and build from the User-Agent', () => {
    expect(clientOf(IOS)).toEqual({ platform: 'ios', build: '9' });
    expect(clientOf(WIDGET)).toEqual({ platform: 'ios', build: '9' });
    expect(clientOf(ANDROID)).toEqual({ platform: 'android', build: null });
    expect(clientOf('okhttp/4.12.0 Trainy/3')).toEqual({ platform: 'android', build: '3' });
    expect(clientOf('Mozilla/5.0 (Macintosh)')).toEqual({ platform: 'other', build: null });
    expect(clientOf(undefined)).toEqual({ platform: 'other', build: null });
  });

  it('drops the port Azure can add to an address', () => {
    expect(bareAddress('203.0.113.5:54321')).toBe('203.0.113.5');
    expect(bareAddress('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(bareAddress('2001:db8::1')).toBe('2001:db8::1');
  });
});

describe('UsageTracker', () => {
  it('counts each client once a day, the app and its widgets as one', () => {
    const clock = new TestClock('2026-12-12T10:00:00+05:30');
    const usage = new UsageTracker({ clock });
    usage.record('203.0.113.5:1000', IOS);
    usage.record('203.0.113.5:2000', WIDGET);
    usage.record('198.51.100.7', ANDROID);
    usage.record('198.51.100.8', 'curl/8.0');
    const day = usage.snapshot()['2026-12-12'];
    expect(day).toEqual({ clients: 2, requests: 4, platforms: { ios: 1, android: 1, other: 1 }, builds: { 'ios 9': 1, 'android unknown': 1 } });

    clock.advance(DAY);
    usage.record('203.0.113.5', IOS);
    expect(usage.snapshot()['2026-12-13']?.clients).toBe(1);
    expect(usage.snapshot()['2026-12-12']?.clients).toBe(2);
  });
});

describe('admin stats', () => {
  const twoAccounts = () =>
    buildAdminStats({
      now: Date.parse('2026-12-12T12:00:00+05:30'),
      accounts: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          appleSub: 'x',
          createdAt: '2026-12-10T21:03:00+05:30',
          sessions: [{ hash: 'f'.repeat(64), createdAt: '2026-12-10T21:03:00+05:30', lastUsedAt: '2026-12-12T09:00:00+05:30' }],
          appleRefreshToken: null,
          clientId: 'in.co.trainy.app',
          data: null,
          dataUpdatedAt: null,
          email: null,
          emailSource: null,
        },
        {
          id: '00000000-0000-4000-8000-000000000002',
          appleSub: 'y',
          createdAt: '2026-12-11T10:00:00+05:30',
          sessions: [],
          appleRefreshToken: 'secret-refresh-token',
          clientId: 'in.co.trainy.web',
          data: {
            name: ' Asha ',
            savedTrips: [{ trainNumber: '12951', date: '2026-12-12', pnr: '8524631907' }],
            friendCodes: ['ABC234', 'DEF567'],
            friendTrains: [],
            pastTrips: [{}, {}, {}],
            myShare: null,
          },
          dataUpdatedAt: '2026-12-11T10:05:00+05:30',
          email: 'asha@example.com',
          emailSource: 'app',
        },
      ],
      devices: [
        {
          token: 'a'.repeat(64),
          platform: 'ios',
          environment: 'production',
          prefs: { platform: true, delays: true, chart: true, arrival: true, journey: false },
          trips: [],
          friendTrips: [],
          validated: true,
          createdAt: '2026-12-12T08:55:00+05:30',
          updatedAt: '2026-12-12T08:55:00+05:30',
        },
      ] as never,
      liveActivities: 0,
      startTokens: 1,
      liveUpdates: 0,
      shares: [],
      usage: { '2026-12-12': { clients: 5, requests: 40, platforms: { ios: 4, android: 1 }, builds: { 'ios 9': 4, 'android unknown': 1 } } },
      providers: [],
      androidClientId: 'in.co.trainy.web',
    });

  it('counts accounts, devices and shares by day and activity', () => {
    const stats = twoAccounts();
    expect(stats.totals).toMatchObject({ accounts: 2, devices: 1, iosDevices: 1, validatedDevices: 1, startTokens: 1 });
    expect(stats.active).toMatchObject({ accounts1d: 1, devices1d: 1, clientsToday: 5, clientsPeak7d: 5, trackedDays: 1 });
    expect(stats.daily).toHaveLength(30);
    expect(stats.daily.at(-1)).toMatchObject({ date: '2026-12-12', newDevices: 1, clients: 5, ios: 4, android: 1 });
    expect(stats.daily.find((d) => d.date === '2026-12-10')?.newAccounts).toBe(1);
    expect(stats.builds[0]).toEqual({ build: 'ios 9', clients: 4 });
  });

  it('lists accounts by name, newest first, without Apple IDs, tokens or PNRs', () => {
    const stats = twoAccounts();
    expect(stats.accounts).toEqual([
      { name: 'Asha', email: 'asha@example.com', platform: 'android', createdAt: '2026-12-11T10:00:00+05:30', lastUsedAt: '2026-12-11T10:00:00+05:30', trips: 1, pastTrips: 3, friends: 2, sharing: false },
      { name: '', email: '', platform: 'ios', createdAt: '2026-12-10T21:03:00+05:30', lastUsedAt: '2026-12-12T09:00:00+05:30', trips: 0, pastTrips: 0, friends: 0, sharing: false },
    ]);
    const text = JSON.stringify(stats);
    for (const secret of ['secret-refresh-token', '8524631907', 'ABC234', '00000000-0000-4000-8000-000000000002', 'f'.repeat(64)]) expect(text).not.toContain(secret);
    expect(text).not.toContain('appleSub');
  });
});

describe('GET /v1/admin/stats', () => {
  it('is absent without an admin token', async () => {
    const { app } = createTestApp();
    const response = await app.inject({ method: 'GET', url: '/v1/admin/stats', headers: { authorization: `Bearer ${TOKEN}` } });
    await app.close();
    expect(response.statusCode).toBe(404);
  });

  it('needs the token, and lets only the dashboard origin read it', async () => {
    const { app } = createTestApp({ ADMIN_TOKEN: TOKEN });
    await app.inject({ method: 'GET', url: '/v1/stations/search?q=NDLS', headers: { 'user-agent': IOS } });

    const denied = await app.inject({ method: 'GET', url: '/v1/admin/stats', headers: { authorization: 'Bearer wrong-token' } });
    expect(denied.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'GET',
      url: '/v1/admin/stats',
      headers: { authorization: `Bearer ${TOKEN}`, origin: 'https://trainy.co.in' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe('https://trainy.co.in');
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.json().data.active.clientsToday).toBe(1);

    const elsewhere = await app.inject({
      method: 'OPTIONS',
      url: '/v1/admin/stats',
      headers: { origin: 'https://example.com', 'access-control-request-method': 'GET' },
    });
    expect(elsewhere.statusCode).toBe(204);
    expect(elsewhere.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });
});
