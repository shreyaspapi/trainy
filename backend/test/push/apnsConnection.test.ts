import { createServer, type Http2Server } from 'node:http2';
import { connect as tcpConnect, createServer as createTcpServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { exportPKCS8, generateKeyPair } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApnsSender, type Push } from '../../src/push/ApnsSender.js';
import { MINUTE, TestClock, spyLogger } from '../helpers.js';

/**
 * An idle connection to APNs can die without either side being told (Azure
 * drops idle outbound flows after 4 minutes). A TCP proxy that goes silent
 * stands in for that: the socket stays open and nothing comes back.
 */
describe('ApnsSender on a connection that died silently', () => {
  let apns: Http2Server;
  let proxy: Server;
  let sender: ApnsSender;
  let received = 0;
  let answer = true;
  const links: Array<{ client: Socket; upstream: Socket; dead: boolean }> = [];
  const clock = new TestClock('2026-12-10T12:00:00+05:30');

  const push: Push = { token: 'ab'.repeat(32), environment: 'sandbox', pushType: 'alert', topic: 'in.co.trainy.app', priority: 10, payload: { aps: {} } };

  /** Every connection open now goes silent; new ones work. */
  const killConnections = () => links.forEach((link) => (link.dead = true));

  beforeEach(async () => {
    received = 0;
    answer = true;
    apns = createServer();
    apns.on('stream', (stream) => {
      received += 1;
      stream.resume();
      if (!answer) return;
      stream.respond({ ':status': 200 });
      stream.end();
    });
    await new Promise<void>((resolve) => apns.listen(0, '127.0.0.1', resolve));
    proxy = createTcpServer((client) => {
      const link = { client, upstream: tcpConnect((apns.address() as AddressInfo).port, '127.0.0.1'), dead: false };
      links.push(link);
      client.on('data', (chunk) => link.dead || link.upstream.write(chunk));
      link.upstream.on('data', (chunk) => link.dead || client.write(chunk));
      for (const socket of [client, link.upstream]) {
        socket.on('error', () => undefined);
        socket.on('close', () => (link.client.destroy(), link.upstream.destroy()));
      }
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    sender = new ApnsSender({
      key: { keyId: 'KEY1234567', teamId: 'FYS9RNAGTV', privateKey: await exportPKCS8(privateKey) },
      clock,
      logger: spyLogger(),
      hosts: { sandbox: origin, production: origin },
      requestTimeoutMs: 300,
      pingTimeoutMs: 100,
    });
  });

  afterEach(async () => {
    sender.close();
    for (const link of links.splice(0)) link.client.destroy();
    await new Promise((resolve) => proxy.close(resolve));
    await new Promise((resolve) => apns.close(resolve));
  });

  it('checks an idle connection first, and delivers at once over a new one', async () => {
    expect(await sender.send(push)).toEqual({ ok: true });
    killConnections();
    clock.advance(8 * MINUTE);
    expect(await sender.send(push)).toEqual({ ok: true });
    expect(received).toBe(2);
    expect(links).toHaveLength(2);
  });

  it('shares one check and one new connection between pushes sent together', async () => {
    await sender.send(push);
    killConnections();
    clock.advance(8 * MINUTE);
    const results = await Promise.all(Array.from({ length: 10 }, () => sender.send(push)));
    expect(results.every((result) => result.ok)).toBe(true);
    expect(links).toHaveLength(2);
  });

  it('keeps a healthy connection, however long it was idle', async () => {
    await sender.send(push);
    clock.advance(8 * MINUTE);
    expect(await sender.send(push)).toEqual({ ok: true });
    expect(links).toHaveLength(1);
  });

  it('drops the connection after a timeout, so the next push works', async () => {
    await sender.send(push);
    killConnections();
    // Too soon after the last answer for a check: this one finds out the hard way.
    expect(await sender.send(push)).toMatchObject({ ok: false, status: 0 });
    expect(await sender.send(push)).toEqual({ ok: true });
    expect(links).toHaveLength(2);
  });
});
