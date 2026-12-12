import { exportPKCS8, generateKeyPair, jwtVerify, decodeProtectedHeader, type CryptoKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FcmServiceAccount } from '../../src/config.js';
import { FCM_SCOPE, FcmSender, isForeignFcmToken } from '../../src/push/FcmSender.js';
import { MINUTE, TestClock, fakeFetch, jsonResponse, spyLogger } from '../helpers.js';

const TOKEN_URI = 'https://oauth2.googleapis.com/token';
const DEVICE = 'dK3x9-Fq_RmA:APA91bH' + 'Zq7'.repeat(40);

const fcmError = (status: number, googleStatus: string, errorCode?: string) =>
  jsonResponse(
    {
      error: {
        code: status,
        message: 'nope',
        status: googleStatus,
        details: errorCode ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }] : [],
      },
    },
    status,
  );

/** Google as seen by the sender: the token endpoint and FCM, both offline. */
function google(answer: (url: URL, body: any) => Response = () => jsonResponse({ name: 'projects/trainy-app/messages/1' })) {
  let issued = 0;
  const fake = fakeFetch((url, init) => {
    if (url.toString() === TOKEN_URI) {
      issued += 1;
      return jsonResponse({ access_token: `ya29.token-${issued}`, expires_in: 3599, token_type: 'Bearer' });
    }
    return answer(url, JSON.parse(String(init?.body)));
  });
  return { ...fake, sends: () => fake.calls.filter((call) => call.url.toString() !== TOKEN_URI), tokenCalls: () => fake.calls.filter((call) => call.url.toString() === TOKEN_URI) };
}

describe('FcmSender', () => {
  let account: FcmServiceAccount;
  let publicKey: CryptoKey;

  beforeAll(async () => {
    const keys = await generateKeyPair('RS256', { extractable: true });
    publicKey = keys.publicKey;
    account = {
      projectId: 'trainy-app',
      clientEmail: 'fcm@trainy-app.iam.gserviceaccount.com',
      privateKey: await exportPKCS8(keys.privateKey),
      privateKeyId: 'key-1',
      tokenUri: TOKEN_URI,
    };
  });

  it('gets an access token with a JWT signed by the service account and sends a high-priority data message', async () => {
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    const g = google();
    const sender = new FcmSender({ account, clock, fetch: g.fetch });
    expect(await sender.send({ token: DEVICE, data: { kind: 'delay', title: 'T', body: 'B' } })).toEqual({ ok: true });

    const [tokenCall] = g.tokenCalls();
    const form = tokenCall!.init!.body as URLSearchParams;
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const assertion = form.get('assertion')!;
    expect(decodeProtectedHeader(assertion)).toMatchObject({ alg: 'RS256', kid: 'key-1' });
    const { payload } = await jwtVerify(assertion, publicKey, { currentDate: new Date(clock.now()) });
    const issuedAt = Math.floor(clock.now() / 1000);
    expect(payload).toEqual({ scope: FCM_SCOPE, iss: account.clientEmail, aud: TOKEN_URI, iat: issuedAt, exp: issuedAt + 3600 });

    const [send] = g.sends();
    expect(send!.url.toString()).toBe('https://fcm.googleapis.com/v1/projects/trainy-app/messages:send');
    expect((send!.init!.headers as Record<string, string>).authorization).toBe('Bearer ya29.token-1');
    expect(JSON.parse(String(send!.init!.body))).toEqual({
      message: { token: DEVICE, data: { kind: 'delay', title: 'T', body: 'B' }, android: { priority: 'high' } },
    });
  });

  it('passes validate_only, collapse key and TTL', async () => {
    const g = google();
    const sender = new FcmSender({ account, clock: new TestClock('2026-12-10T12:00:00+05:30'), fetch: g.fetch });
    await sender.send({ token: DEVICE, data: { kind: 'check' }, validateOnly: true });
    await sender.send({ token: DEVICE, data: { kind: 'live' }, collapseKey: 'live-12951', ttlSeconds: 1800 });
    const bodies = g.sends().map((call) => JSON.parse(String(call.init!.body)));
    expect(bodies[0]).toEqual({ validate_only: true, message: { token: DEVICE, data: { kind: 'check' }, android: { priority: 'high' } } });
    expect(bodies[1].message.android).toEqual({ priority: 'high', collapse_key: 'live-12951', ttl: '1800s' });
  });

  it('reuses the access token until 5 minutes before it expires, and drops one FCM refuses', async () => {
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    let status = 200;
    const g = google(() => (status === 200 ? jsonResponse({}) : fcmError(401, 'UNAUTHENTICATED')));
    const sender = new FcmSender({ account, clock, fetch: g.fetch });
    await Promise.all([sender.send({ token: DEVICE, data: {} }), sender.send({ token: DEVICE, data: {} })]);
    expect(g.tokenCalls()).toHaveLength(1);
    clock.advance(54 * MINUTE);
    await sender.send({ token: DEVICE, data: {} });
    expect(g.tokenCalls()).toHaveLength(1);
    clock.advance(2 * MINUTE);
    await sender.send({ token: DEVICE, data: {} });
    expect(g.tokenCalls()).toHaveLength(2);

    status = 401;
    expect(await sender.send({ token: DEVICE, data: {} })).toMatchObject({ ok: false, status: 401, unregistered: false });
    status = 200;
    await sender.send({ token: DEVICE, data: {} });
    expect(g.tokenCalls()).toHaveLength(3);
  });

  it.each([
    [fcmError(404, 'NOT_FOUND', 'UNREGISTERED'), { ok: false, status: 404, reason: 'UNREGISTERED', unregistered: true }],
    [fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT'), { ok: false, status: 400, reason: 'INVALID_ARGUMENT', unregistered: true }],
    [fcmError(403, 'PERMISSION_DENIED', 'SENDER_ID_MISMATCH'), { ok: false, status: 403, reason: 'SENDER_ID_MISMATCH', unregistered: false }],
    [fcmError(429, 'RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED'), { ok: false, status: 429, reason: 'QUOTA_EXCEEDED', unregistered: false }],
    [fcmError(503, 'UNAVAILABLE'), { ok: false, status: 503, reason: 'UNAVAILABLE', unregistered: false }],
    [new Response('<html>', { status: 502 }), { ok: false, status: 502, reason: null, unregistered: false }],
  ])('reads FCM errors: %#', async (response, expected) => {
    const g = google(() => response);
    const sender = new FcmSender({ account, clock: new TestClock('2026-12-10T12:00:00+05:30'), fetch: g.fetch });
    expect(await sender.send({ token: DEVICE, data: {} })).toEqual(expected);
  });

  it('treats gone, malformed and foreign tokens as not ours', () => {
    expect(isForeignFcmToken({ ok: false, status: 404, reason: 'UNREGISTERED', unregistered: true })).toBe(true);
    expect(isForeignFcmToken({ ok: false, status: 403, reason: 'SENDER_ID_MISMATCH', unregistered: false })).toBe(true);
    expect(isForeignFcmToken({ ok: false, status: 503, reason: 'UNAVAILABLE', unregistered: false })).toBe(false);
  });

  it('answers status 0 on a network failure or when no access token can be had, and logs no secrets', async () => {
    const down = fakeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const logger = spyLogger();
    const sender = new FcmSender({ account, clock: new TestClock('2026-12-10T12:00:00+05:30'), fetch: down.fetch, logger });
    expect(await sender.send({ token: DEVICE, data: {} })).toEqual({ ok: false, status: 0, reason: 'AuthFailed', unregistered: false });

    const refusing = fakeFetch((url) => (url.toString() === TOKEN_URI ? jsonResponse({ error: 'invalid_grant' }, 400) : jsonResponse({})));
    const other = new FcmSender({ account, clock: new TestClock('2026-12-10T12:00:00+05:30'), fetch: refusing.fetch, logger });
    expect(await other.send({ token: DEVICE, data: {} })).toMatchObject({ ok: false, status: 0 });
    expect(logger.lines()).not.toContain(DEVICE);
    expect(logger.lines()).not.toContain('PRIVATE KEY');

    let calls = 0;
    const flaky = fakeFetch((url) => {
      if (url.toString() === TOKEN_URI) return jsonResponse({ access_token: 'ya29.x', expires_in: 3599 });
      calls += 1;
      throw new TypeError('fetch failed');
    });
    const third = new FcmSender({ account, clock: new TestClock('2026-12-10T12:00:00+05:30'), fetch: flaky.fetch });
    expect(await third.send({ token: DEVICE, data: {} })).toEqual({ ok: false, status: 0, reason: 'TypeError', unregistered: false });
    expect(calls).toBe(1);
  });
});
