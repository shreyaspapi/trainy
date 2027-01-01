/**
 * Sign in with Apple, server side.
 *
 * The app sends the identity token Apple gave it. That token is a JWT signed
 * by Apple; checking the signature against Apple's published keys, the
 * issuer, our bundle ID as audience and the expiry proves who the user is.
 * Its `sub` is the user's stable, app-specific Apple ID.
 *
 * Optionally (when a Sign in with Apple key is configured) the one-time
 * authorization code is swapped for a refresh token, which is what Apple's
 * revoke endpoint takes when the user deletes their account. App Review
 * expects that revocation.
 *
 * The Android app signs in through Apple's web flow, so its tokens are issued
 * to the Services ID instead of the bundle ID. Whatever the token's audience,
 * that audience is the `client_id` of the code exchange and of the revoke,
 * and a web-flow code also needs the return URL it was issued for.
 */
import { SignJWT, createRemoteJWKSet, importPKCS8, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { FastifyBaseLogger } from 'fastify';
import { UnauthorizedError } from '../domain/errors.js';

export const APPLE_ISSUER = 'https://appleid.apple.com';

export interface AppleIdentity {
  /** Apple's stable identifier for this user and this team. */
  sub: string;
  /** The bundle ID (iOS) or Services ID (web flow, Android) the token was issued to. */
  audience: string;
  /**
   * The email the user shared with Trainy (often an Apple relay address), when
   * they allowed the email scope. Kept only to answer support requests.
   */
  email?: string;
}

export interface AppleIdentityVerifier {
  verify(identityToken: string): Promise<AppleIdentity>;
}

export class JwksAppleIdentityVerifier implements AppleIdentityVerifier {
  private readonly keys: JWTVerifyGetKey;

  constructor(
    private readonly audiences: string[],
    keys?: JWTVerifyGetKey,
    private readonly now: () => number = Date.now,
  ) {
    this.keys = keys ?? createRemoteJWKSet(new URL(`${APPLE_ISSUER}/auth/keys`));
  }

  async verify(identityToken: string): Promise<AppleIdentity> {
    try {
      const { payload } = await jwtVerify(identityToken, this.keys, {
        issuer: APPLE_ISSUER,
        audience: this.audiences,
        currentDate: new Date(this.now()),
      });
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw new Error('no subject');
      const audience = Array.isArray(payload.aud) ? payload.aud[0] : payload.aud;
      const email = typeof payload.email === 'string' && payload.email.length <= 254 ? payload.email : undefined;
      return { sub: payload.sub, audience: audience ?? '', ...(email ? { email } : {}) };
    } catch (error) {
      throw new UnauthorizedError('Sign in with Apple could not be checked. Please try again.', { cause: error });
    }
  }
}

/** Swaps authorization codes for refresh tokens and revokes them. */
export interface AppleTokenRevoker {
  /** The refresh token for this code, or `null` when Apple refused or it is not configured. */
  refreshTokenFor(authorizationCode: string, clientId: string): Promise<string | null>;
  revoke(refreshToken: string, clientId: string): Promise<void>;
}

export interface AppleKeyConfig {
  teamId: string;
  keyId: string;
  /** The `.p8` file's contents. */
  privateKey: string;
  /** Return URL per client ID, for codes from the web flow (Services ID → its redirect URI). */
  redirectUris?: Record<string, string>;
}

export class AppleRestRevoker implements AppleTokenRevoker {
  constructor(
    private readonly config: AppleKeyConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly logger?: FastifyBaseLogger,
  ) {}

  /** The short-lived JWT Apple wants as `client_secret`, signed with the Sign in with Apple key. */
  private async clientSecret(clientId: string): Promise<string> {
    const key = await importPKCS8(this.config.privateKey, 'ES256');
    return new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: this.config.keyId })
      .setIssuer(this.config.teamId)
      .setSubject(clientId)
      .setAudience(APPLE_ISSUER)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
  }

  async refreshTokenFor(authorizationCode: string, clientId: string): Promise<string | null> {
    const redirectUri = this.config.redirectUris?.[clientId];
    try {
      const response = await this.fetchImpl(`${APPLE_ISSUER}/auth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: await this.clientSecret(clientId),
          code: authorizationCode,
          grant_type: 'authorization_code',
          ...(redirectUri ? { redirect_uri: redirectUri } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        this.logger?.warn({ status: response.status }, 'apple token exchange refused');
        return null;
      }
      const body = (await response.json()) as { refresh_token?: unknown };
      return typeof body.refresh_token === 'string' ? body.refresh_token : null;
    } catch (error) {
      this.logger?.warn({ err: (error as Error).message }, 'apple token exchange failed');
      return null;
    }
  }

  async revoke(refreshToken: string, clientId: string): Promise<void> {
    try {
      const response = await this.fetchImpl(`${APPLE_ISSUER}/auth/revoke`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: await this.clientSecret(clientId),
          token: refreshToken,
          token_type_hint: 'refresh_token',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) this.logger?.warn({ status: response.status }, 'apple token revoke refused');
    } catch (error) {
      // The account is deleted either way; a failed revoke is only logged.
      this.logger?.warn({ err: (error as Error).message }, 'apple token revoke failed');
    }
  }
}
