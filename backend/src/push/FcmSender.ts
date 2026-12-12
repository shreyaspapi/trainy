/**
 * Sending to Android through Firebase Cloud Messaging (HTTP v1 API).
 *
 * Auth: an OAuth 2.0 access token for the Firebase service account, got by
 * posting an RS256 JWT signed with the account's private key to Google's
 * token endpoint, and reused until 5 minutes before it expires. A token FCM
 * refuses (401) is dropped and fetched again for the next message.
 *
 * Only data messages are sent (never notification messages), at high
 * priority, so the app decides how each one is shown. Every data value is a
 * string, as FCM requires.
 *
 * Tokens, the key and the access token are never logged.
 */
import { SignJWT, importPKCS8 } from 'jose';
import type { FcmServiceAccount } from '../config.js';
import { MINUTE_MS, type Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import type { PushResult } from './ApnsSender.js';

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const FCM_ENDPOINT = 'https://fcm.googleapis.com/v1/projects';
/** An access token is renewed this long before Google says it expires. */
export const ACCESS_TOKEN_MARGIN_MS = 5 * MINUTE_MS;
const REQUEST_TIMEOUT_MS = 10_000;

export interface FcmMessage {
  /** The device's FCM registration token. */
  token: string;
  /** The data payload: string values only. */
  data: Record<string, string>;
  /** Replaces an undelivered message with the same key (Live Updates: only the newest matters). */
  collapseKey?: string;
  /** Seconds FCM keeps the message for an offline device; FCM's default (4 weeks) when left out. */
  ttlSeconds?: number;
  /** Checks the token without delivering anything (`validate_only`). */
  validateOnly?: boolean;
}

/** FCM's counterpart of `PushSender`: same result type, same "enabled" switch. */
export interface FcmPushSender {
  /** False when FCM is not configured: nothing is sent and Android devices are not watched. */
  readonly enabled: boolean;
  send(message: FcmMessage): Promise<PushResult>;
  close(): void;
}

/** Used when `FCM_SERVICE_ACCOUNT` is missing. */
export class DisabledFcmSender implements FcmPushSender {
  readonly enabled = false;

  async send(): Promise<PushResult> {
    return { ok: false, status: 0, reason: 'Disabled', unregistered: false };
  }

  close(): void {}
}

/** FCM error codes that mean the token will never work for us. */
const DEAD_TOKEN_REASONS = new Set(['UNREGISTERED', 'INVALID_ARGUMENT']);

/** Whether FCM said the token is unusable for us: gone, malformed, or another Firebase project's. */
export const isForeignFcmToken = (result: PushResult): boolean =>
  !result.ok && (result.unregistered || result.reason === 'SENDER_ID_MISMATCH');

export interface FcmSenderOptions {
  account: FcmServiceAccount;
  clock: Clock;
  fetch?: typeof fetch;
  logger?: Logger;
}

export class FcmSender implements FcmPushSender {
  readonly enabled = true;
  private readonly account: FcmServiceAccount;
  private readonly clock: Clock;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private accessToken: { value: string; expiresAt: number } | null = null;
  private fetching: Promise<string> | null = null;

  constructor(options: FcmSenderOptions) {
    this.account = options.account;
    this.clock = options.clock;
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? silentLogger;
  }

  async send(message: FcmMessage): Promise<PushResult> {
    let accessToken: string;
    try {
      accessToken = await this.token();
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'fcm access token could not be had');
      return { ok: false, status: 0, reason: 'AuthFailed', unregistered: false };
    }
    const result = await this.post(message, accessToken);
    if (!result.ok && result.status === 401) this.accessToken = null;
    return result;
  }

  close(): void {}

  /** The cached access token, or a new one (one request at a time). */
  private async token(): Promise<string> {
    const now = this.clock.now();
    if (this.accessToken && now < this.accessToken.expiresAt - ACCESS_TOKEN_MARGIN_MS) return this.accessToken.value;
    this.fetching ??= this.fetchToken().finally(() => {
      this.fetching = null;
    });
    return this.fetching;
  }

  private async fetchToken(): Promise<string> {
    const now = this.clock.now();
    const key = await importPKCS8(this.account.privateKey, 'RS256');
    const assertion = await new SignJWT({ scope: FCM_SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', ...(this.account.privateKeyId ? { kid: this.account.privateKeyId } : {}) })
      .setIssuer(this.account.clientEmail)
      .setAudience(this.account.tokenUri)
      .setIssuedAt(Math.floor(now / 1000))
      .setExpirationTime(Math.floor(now / 1000) + 3600)
      .sign(key);
    const response = await this.fetchImpl(this.account.tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`token endpoint answered ${response.status}`);
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string') throw new Error('token endpoint sent no access token');
    const lifetimeMs = (typeof body.expires_in === 'number' ? body.expires_in : 3600) * 1000;
    this.accessToken = { value: body.access_token, expiresAt: now + lifetimeMs };
    return body.access_token;
  }

  private async post(message: FcmMessage, accessToken: string): Promise<PushResult> {
    const android: Record<string, unknown> = { priority: 'high' };
    if (message.collapseKey) android.collapse_key = message.collapseKey;
    if (message.ttlSeconds !== undefined) android.ttl = `${message.ttlSeconds}s`;
    let response: Response;
    try {
      response = await this.fetchImpl(`${FCM_ENDPOINT}/${encodeURIComponent(this.account.projectId)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(message.validateOnly ? { validate_only: true } : {}),
          message: { token: message.token, data: message.data, android },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, status: 0, reason: (error as Error).name, unregistered: false };
    }
    if (response.ok) return { ok: true };
    const reason = await errorCodeOf(response);
    return {
      ok: false,
      status: response.status,
      reason,
      unregistered: response.status === 404 || (reason !== null && DEAD_TOKEN_REASONS.has(reason)),
    };
  }
}

/** FCM's own error code (`details[].errorCode`), else the Google status (`error.status`). */
async function errorCodeOf(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { status?: unknown; details?: Array<{ errorCode?: unknown }> } };
    const detail = body.error?.details?.find((item) => typeof item?.errorCode === 'string')?.errorCode;
    if (typeof detail === 'string') return detail;
    return typeof body.error?.status === 'string' ? body.error.status : null;
  } catch {
    return null;
  }
}
