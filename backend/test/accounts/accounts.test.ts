import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT, createLocalJWKSet, decodeJwt, decodeProtectedHeader, exportJWK, exportPKCS8, generateKeyPair } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FileAccountRepository, MemoryAccountRepository } from '../../src/accounts/AccountRepository.js';
import { AccountService, MAX_SESSIONS } from '../../src/accounts/AccountService.js';
import { APPLE_ISSUER, AppleRestRevoker, JwksAppleIdentityVerifier, type AppleTokenRevoker } from '../../src/accounts/AppleIdentity.js';
import { ErrorEnvelopeSchema, SessionSchema, SyncedSchema, envelopeOf, type SyncData } from '../../src/domain/contract.js';
import { UnauthorizedError } from '../../src/domain/errors.js';
import { MemoryShareRepository } from '../../src/shares/ShareRepository.js';
import { ShareService } from '../../src/shares/ShareService.js';
import { TestClock } from '../helpers.js';
import { createTestApp, type TestApp } from '../http/testApp.js';

const NOW = '2026-12-10T12:00:00+05:30';
const BUNDLE = 'in.co.trainy.app';

const data: SyncData = {
  name: 'Shreyas',
  savedTrips: [{ trainNumber: '12951', date: '2026-12-12', pnr: '8524631907' }],
  friendCodes: ['K7Q2MX'],
  friendTrains: [{ id: 'a1', name: 'Amma', trainNumber: '12002', date: '2026-12-13', fromCode: 'NDLS', toCode: 'RKMP' }],
  pastTrips: [{ id: '12951-2026-11-01', delayMinutes: 12 }],
  myShare: null,
};

/** A fake Apple: tokens look like `apple:<sub>`. */
const fakeVerifier = {
  verify: async (token: string) => {
    if (!token.startsWith('apple:')) throw new UnauthorizedError('Sign in with Apple could not be checked. Please try again.');
    return { sub: token.slice('apple:'.length), audience: BUNDLE };
  },
};

class RecordingRevoker implements AppleTokenRevoker {
  revoked: string[] = [];
  async refreshTokenFor(code: string) {
    return `refresh-for-${code}`;
  }
  async revoke(token: string) {
    this.revoked.push(token);
  }
}

function setup() {
  const clock = new TestClock(NOW);
  const repository = new MemoryAccountRepository();
  const shares = new ShareService({ repository: new MemoryShareRepository(), clock });
  const revoker = new RecordingRevoker();
  const accounts = new AccountService({ repository, verifier: fakeVerifier, revoker, shares, clock });
  return { clock, repository, shares, revoker, accounts };
}

describe('JwksAppleIdentityVerifier', () => {
  let sign: (claims: Record<string, unknown>, options?: { expiresAt?: number; issuer?: string }) => Promise<string>;
  let verifier: JwksAppleIdentityVerifier;
  let strangerToken: string;
  const now = Date.parse(NOW);

  beforeAll(async () => {
    const apple = await generateKeyPair('RS256');
    const stranger = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(apple.publicKey)), kid: 'apple-1', alg: 'RS256' };
    verifier = new JwksAppleIdentityVerifier([BUNDLE], createLocalJWKSet({ keys: [jwk] }), () => now);
    sign = (claims, options = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'apple-1' })
        .setIssuer(options.issuer ?? APPLE_ISSUER)
        .setIssuedAt(Math.floor(now / 1000) - 60)
        .setExpirationTime(options.expiresAt ?? Math.floor(now / 1000) + 600)
        .sign(apple.privateKey);
    strangerToken = await new SignJWT({ sub: 'x', aud: BUNDLE })
      .setProtectedHeader({ alg: 'RS256', kid: 'apple-1' })
      .setIssuer(APPLE_ISSUER)
      .setExpirationTime(Math.floor(now / 1000) + 600)
      .sign(stranger.privateKey);
  });

  it('accepts a token Apple signed for our app', async () => {
    expect(await verifier.verify(await sign({ sub: '001234.abcd', aud: BUNDLE }))).toEqual({ sub: '001234.abcd', audience: BUNDLE });
  });

  it.each([
    ['another app', { sub: 'u', aud: 'com.example.other' }, {}],
    ['another issuer', { sub: 'u', aud: BUNDLE }, { issuer: 'https://evil.example' }],
    ['an expired token', { sub: 'u', aud: BUNDLE }, { expiresAt: Math.floor(now / 1000) - 120 }],
    ['no subject', { aud: BUNDLE }, {}],
  ])('refuses %s', async (_name, claims, options) => {
    await expect(verifier.verify(await sign(claims, options))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('refuses a token signed by anyone else, and garbage', async () => {
    await expect(verifier.verify(strangerToken)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(verifier.verify('not.a.jwt')).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

describe('AppleRestRevoker', () => {
  it('exchanges the code and revokes with a client secret signed by the Sign in with Apple key', async () => {
    const key = await generateKeyPair('ES256', { extractable: true });
    const calls: { url: string; body: URLSearchParams }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body as URLSearchParams });
      return new Response(JSON.stringify({ refresh_token: 'r-token' }), { status: 200 });
    }) as unknown as typeof fetch;
    const revoker = new AppleRestRevoker({ teamId: 'FYS9RNAGTV', keyId: 'KEY123', privateKey: await exportPKCS8(key.privateKey) }, fakeFetch);

    expect(await revoker.refreshTokenFor('code-1', BUNDLE)).toBe('r-token');
    await revoker.revoke('r-token', BUNDLE);

    expect(calls.map((call) => call.url)).toEqual([`${APPLE_ISSUER}/auth/token`, `${APPLE_ISSUER}/auth/revoke`]);
    expect(calls[0]?.body.get('code')).toBe('code-1');
    expect(calls[1]?.body.get('token')).toBe('r-token');
    const secret = calls[0]?.body.get('client_secret') ?? '';
    expect(decodeProtectedHeader(secret)).toMatchObject({ alg: 'ES256', kid: 'KEY123' });
    expect(decodeJwt(secret)).toMatchObject({ iss: 'FYS9RNAGTV', sub: BUNDLE, aud: APPLE_ISSUER });
  });

  it('answers null when Apple refuses the code', async () => {
    const key = await generateKeyPair('ES256', { extractable: true });
    const refuse = (async () => new Response('{}', { status: 400 })) as unknown as typeof fetch;
    const revoker = new AppleRestRevoker({ teamId: 'T', keyId: 'K', privateKey: await exportPKCS8(key.privateKey) }, refuse);
    expect(await revoker.refreshTokenFor('bad', BUNDLE)).toBeNull();
    await expect(revoker.revoke('x', BUNDLE)).resolves.toBeUndefined();
  });
});

describe('AccountService', () => {
  it('creates an account on first sign-in and finds it again after', async () => {
    const { accounts } = setup();
    const first = await accounts.signInWithApple('apple:u1');
    expect(first.isNew).toBe(true);
    expect(SessionSchema.parse(first)).toEqual(first);

    const again = await accounts.signInWithApple('apple:u1');
    expect(again.isNew).toBe(false);
    expect(again.account).toEqual(first.account);
    expect(again.token).not.toBe(first.token);

    const other = await accounts.signInWithApple('apple:u2');
    expect(other.account.id).not.toBe(first.account.id);
  });

  it('authenticates session tokens and never stores them', async () => {
    const { accounts, repository } = setup();
    const { token, account } = await accounts.signInWithApple('apple:u1');
    expect((await accounts.authenticate(token)).id).toBe(account.id);
    expect(JSON.stringify(await repository.get(account.id))).not.toContain(token);
    await expect(accounts.authenticate(undefined)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(accounts.authenticate('x'.repeat(43))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('lets a session go stale after 180 days without use', async () => {
    const { accounts, clock } = setup();
    const { token } = await accounts.signInWithApple('apple:u1');
    clock.set('2027-06-08T12:00:00+05:30'); // 180 days later: still fine, and touched
    await expect(accounts.authenticate(token)).resolves.toBeDefined();
    clock.set('2027-12-06T12:00:00+05:30'); // 181 days after that
    await expect(accounts.authenticate(token)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it(`keeps the ${MAX_SESSIONS} newest sessions`, async () => {
    const { accounts } = setup();
    const tokens: string[] = [];
    for (let i = 0; i <= MAX_SESSIONS; i += 1) tokens.push((await accounts.signInWithApple('apple:u1')).token);
    await expect(accounts.authenticate(tokens[0])).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(accounts.authenticate(tokens[MAX_SESSIONS])).resolves.toBeDefined();
  });

  it('signs one session out', async () => {
    const { accounts } = setup();
    const phone = await accounts.signInWithApple('apple:u1');
    const ipad = await accounts.signInWithApple('apple:u1');
    await accounts.signOut(phone.token);
    await expect(accounts.authenticate(phone.token)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(accounts.authenticate(ipad.token)).resolves.toBeDefined();
  });

  it('stores the synced data', async () => {
    const { accounts } = setup();
    const { token } = await accounts.signInWithApple('apple:u1');
    expect(accounts.synced(await accounts.authenticate(token))).toEqual({ data: null, updatedAt: null });
    expect(await accounts.saveData(await accounts.authenticate(token), data)).toEqual({ data, updatedAt: NOW });
    expect(accounts.synced(await accounts.authenticate(token)).data).toEqual(data);
  });

  it('deletes everything, including the share, and revokes the Apple grant', async () => {
    const { accounts, shares, revoker, repository } = setup();
    const { token, account } = await accounts.signInWithApple('apple:u1', 'code-1');
    const share = await shares.create({ name: 'Shreyas', trips: [] });
    await accounts.saveData(await accounts.authenticate(token), { ...data, myShare: { code: share.code, key: share.key } });

    await accounts.delete(await accounts.authenticate(token));
    expect(await repository.get(account.id)).toBeNull();
    await expect(accounts.authenticate(token)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(shares.get(share.code)).rejects.toMatchObject({ code: 'not_found' });
    expect(revoker.revoked).toEqual(['refresh-for-code-1']);

    // Signing in again starts a new, empty account.
    const fresh = await accounts.signInWithApple('apple:u1');
    expect(fresh.isNew).toBe(true);
  });
});

describe('FileAccountRepository', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-accounts-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps one file per account across restarts and removes it on delete', async () => {
    const clock = new TestClock(NOW);
    const shares = new ShareService({ repository: new MemoryShareRepository(), clock });
    const make = () => new AccountService({ repository: new FileAccountRepository(dir), verifier: fakeVerifier, shares, clock });

    const before = make();
    const { token, account } = await before.signInWithApple('apple:u1');
    await before.saveData(await before.authenticate(token), data);
    expect(readdirSync(dir)).toEqual([`${account.id}.json`]);
    expect(readFileSync(join(dir, `${account.id}.json`), 'utf8')).not.toContain(token);

    const after = make();
    expect(after.synced(await after.authenticate(token)).data).toEqual(data);
    await after.delete(await after.authenticate(token));
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('account routes', () => {
  let test: TestApp;
  afterEach(async () => test?.app.close());

  const start = () => {
    test = createTestApp({}, { appleVerifier: fakeVerifier }, NOW);
    return test;
  };
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token?: string, payload?: unknown) => {
    const response = await test.app.inject({
      method,
      url,
      payload: payload as object | undefined,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: response.statusCode, body: response.body === '' ? null : response.json() };
  };

  it('signs in, syncs, signs out and deletes', async () => {
    start();
    const signIn = await call('POST', '/v1/auth/apple', undefined, { identityToken: 'apple:test-user-000001', authorizationCode: 'c' });
    expect(signIn.status).toBe(200);
    const session = envelopeOf(SessionSchema).parse(signIn.body).data;
    expect(session.isNew).toBe(true);

    expect((await call('GET', '/v1/me', session.token)).body.data).toEqual(session.account);
    expect(envelopeOf(SyncedSchema).parse((await call('GET', '/v1/me/data', session.token)).body).data).toEqual({ data: null, updatedAt: null });

    const saved = await call('PUT', '/v1/me/data', session.token, data);
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({ data, updatedAt: NOW });
    expect((await call('GET', '/v1/me/data', session.token)).body.data.data).toEqual(data);

    expect((await call('POST', '/v1/auth/signout', session.token)).status).toBe(204);
    expect((await call('GET', '/v1/me', session.token)).status).toBe(401);

    const back = (await call('POST', '/v1/auth/apple', undefined, { identityToken: 'apple:test-user-000001' })).body.data;
    expect(back.isNew).toBe(false);
    expect((await call('DELETE', '/v1/me', back.token)).status).toBe(204);
    expect((await call('GET', '/v1/me', back.token)).status).toBe(401);
  });

  it('answers unauthorized without a valid session or Apple token', async () => {
    start();
    for (const [method, url] of [['GET', '/v1/me'], ['GET', '/v1/me/data'], ['DELETE', '/v1/me'], ['POST', '/v1/auth/signout']] as const) {
      const response = await call(method, url);
      expect(response.status).toBe(401);
      expect(ErrorEnvelopeSchema.parse(response.body).error.code).toBe('unauthorized');
    }
    expect((await call('GET', '/v1/me', 'y'.repeat(43))).status).toBe(401);
    const refused = await call('POST', '/v1/auth/apple', undefined, { identityToken: 'forged-token-from-somewhere' });
    expect(refused.status).toBe(401);
    expect(refused.body.error.message).toBe('Sign in with Apple could not be checked. Please try again.');
  });

  it('validates the sign-in body and the synced data', async () => {
    start();
    expect((await call('POST', '/v1/auth/apple', undefined, {})).body.error.message).toBe('An identity token is required.');
    const { token } = (await call('POST', '/v1/auth/apple', undefined, { identityToken: 'apple:test-user-000002' })).body.data;
    for (const bad of [
      { ...data, savedTrips: [{ trainNumber: '1', date: '2026-12-12', pnr: null }] },
      { ...data, friendCodes: ['nope'] },
      { ...data, name: 'A'.repeat(41) },
      { ...data, myShare: { code: 'K7Q2MX', key: 'short' } },
      { ...data, extra: true },
    ]) {
      expect((await call('PUT', '/v1/me/data', token, bad)).status).toBe(400);
    }
  });

  it('accepts a large passport, up to the limit', async () => {
    start();
    const { token } = (await call('POST', '/v1/auth/apple', undefined, { identityToken: 'apple:test-user-000003' })).body.data;
    const pastTrips = Array.from({ length: 3000 }, (_, i) => ({ id: `trip-${i}`, name: 'Mumbai Rajdhani', fromCode: 'MMCT', toCode: 'NDLS', delayMinutes: i % 90 }));
    expect((await call('PUT', '/v1/me/data', token, { ...data, pastTrips })).status).toBe(200);
    expect((await call('PUT', '/v1/me/data', token, { ...data, pastTrips: [...pastTrips, { id: 'one-too-many' }] })).status).toBe(400);
  });
});
