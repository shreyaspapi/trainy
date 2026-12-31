import { createServer, type Http2Server, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { exportPKCS8, generateKeyPair, jwtVerify, decodeProtectedHeader, type CryptoKey } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApnsSender, type Push } from '../../src/push/ApnsSender.js';
import { MINUTE, TestClock, spyLogger } from '../helpers.js';

/** A local, plain-text HTTP/2 stand-in for APNs. Never talks to Apple. */
describe('ApnsSender', () => {
  let server: Http2Server;
  let origin: string;
  let privateKey: string;
  let publicKey: CryptoKey;
  const received: Array<{ headers: IncomingHttpHeaders; body: string }> = [];
  let reply: { status: number; body?: object } = { status: 200 };

  beforeAll(async () => {
    const keys = await generateKeyPair('ES256', { extractable: true });
    privateKey = await exportPKCS8(keys.privateKey);
    publicKey = keys.publicKey;
    server = createServer();
    server.on('stream', (stream, headers) => {
      let body = '';
      stream.on('data', (chunk) => (body += chunk));
      stream.on('end', () => {
        received.push({ headers, body });
        stream.respond({ ':status': reply.status, 'content-type': 'application/json' });
        stream.end(reply.body ? JSON.stringify(reply.body) : '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    received.length = 0;
    reply = { status: 200 };
  });

  const push: Push = {
    token: 'ab'.repeat(32),
    environment: 'sandbox',
    pushType: 'alert',
    topic: 'in.co.trainy.app',
    priority: 10,
    payload: { aps: { alert: { title: '12951 Mumbai Rajdhani', body: 'Platform 5 at Mumbai Central' } } },
  };

  const sender = (clock = new TestClock('2026-12-10T12:00:00+05:30'), key = privateKey, logger = spyLogger()) =>
    new ApnsSender({
      key: { keyId: 'KEY1234567', teamId: 'FYS9RNAGTV', privateKey: key },
      clock,
      logger,
      hosts: { sandbox: origin, production: `${origin}/unused` },
    });

  it('posts the payload with a signed provider token and the push headers', async () => {
    const apns = sender();
    expect(await apns.send(push)).toEqual({ ok: true });
    apns.close();

    const [request] = received;
    expect(request?.headers).toMatchObject({
      ':method': 'POST',
      ':path': `/3/device/${push.token}`,
      'apns-push-type': 'alert',
      'apns-topic': 'in.co.trainy.app',
      'apns-priority': '10',
    });
    expect(JSON.parse(request!.body)).toEqual(push.payload);
    const jwt = String(request!.headers.authorization).replace(/^bearer /, '');
    expect(decodeProtectedHeader(jwt)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    const { payload } = await jwtVerify(jwt, publicKey, { issuer: 'FYS9RNAGTV', currentDate: new Date('2026-12-10T12:00:00+05:30') });
    expect(payload.iat).toBe(Date.parse('2026-12-10T12:00:00+05:30') / 1000);
  });

  it('says when a push expires and which one it replaces, only when asked to', async () => {
    const apns = sender();
    await apns.send(push);
    await apns.send({ ...push, expiresAt: Date.parse('2026-12-10T13:00:00+05:30'), collapseId: 'platform-1' });
    apns.close();
    expect(received[0]!.headers).not.toHaveProperty('apns-expiration');
    expect(received[0]!.headers).not.toHaveProperty('apns-collapse-id');
    expect(received[1]!.headers).toMatchObject({
      'apns-expiration': String(Date.parse('2026-12-10T13:00:00+05:30') / 1000),
      'apns-collapse-id': 'platform-1',
    });
  });

  it('renews a refused provider token and sends the push again, once', async () => {
    reply = { status: 403, body: { reason: 'ExpiredProviderToken' } };
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    const apns = sender(clock);
    expect(await apns.send(push)).toMatchObject({ ok: false, status: 403 });
    apns.close();
    expect(received).toHaveLength(2);
    expect(received[1]!.headers.authorization).not.toBe(received[0]!.headers.authorization);
  });

  it('reuses the provider token for 50 minutes', async () => {
    const clock = new TestClock('2026-12-10T12:00:00+05:30');
    const apns = sender(clock);
    await apns.send(push);
    clock.advance(49 * MINUTE);
    await apns.send(push);
    clock.advance(2 * MINUTE);
    await apns.send(push);
    apns.close();
    const tokens = received.map((request) => request.headers.authorization);
    expect(tokens[0]).toBe(tokens[1]);
    expect(tokens[2]).not.toBe(tokens[1]);
  });

  it.each([
    [410, 'Unregistered', true],
    [400, 'BadDeviceToken', true],
    [400, 'BadTopic', false],
    [429, 'TooManyRequests', false],
  ])('reports %i %s (token gone: %s)', async (status, reason, unregistered) => {
    reply = { status, body: { reason } };
    const apns = sender();
    expect(await apns.send(push)).toEqual({ ok: false, status, reason, unregistered });
    apns.close();
  });

  it('fails softly with a key it cannot use, without logging it', async () => {
    const logger = spyLogger();
    const apns = sender(undefined, '-----BEGIN PRIVATE KEY-----\nnot a key\n-----END PRIVATE KEY-----', logger);
    expect(await apns.send(push)).toEqual({ ok: false, status: 0, reason: 'KeyUnusable', unregistered: false });
    expect(received).toEqual([]);
    expect(logger.lines()).not.toContain('not a key');
    expect(logger.lines()).not.toContain(push.token);
  });
});
