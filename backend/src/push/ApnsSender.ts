/**
 * Sending to Apple Push Notification service.
 *
 * Token-based auth: an ES256 JWT signed with the APNs key, reused for 50
 * minutes (Apple refuses tokens older than an hour and throttles ones renewed
 * more often than every 20 minutes). HTTP/2 to the production or sandbox host,
 * per registration, one long-lived connection each.
 *
 * Tokens, the key and the JWT are never logged.
 */
import { connect, constants, type ClientHttp2Session } from 'node:http2';
import { SignJWT, importPKCS8 } from 'jose';
import type { Clock } from '../domain/time.js';
import { MINUTE_MS } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import type { ApnsEnvironment } from './model.js';

export interface Push {
  token: string;
  environment: ApnsEnvironment;
  /** `background` is used only to check a new device token (a silent push, priority 5). */
  pushType: 'alert' | 'liveactivity' | 'background';
  topic: string;
  priority: 5 | 10;
  payload: object;
}

export type PushResult =
  | { ok: true }
  | {
      ok: false;
      /** HTTP status; 0 when no answer came (network, timeout, disabled). */
      status: number;
      reason: string | null;
      /** The token is no longer valid: the registration should be removed. */
      unregistered: boolean;
    };

export interface PushSender {
  /** False when APNs is not configured: nothing is sent and the watcher stays idle. */
  readonly enabled: boolean;
  send(push: Push): Promise<PushResult>;
  close(): void;
}

/** Used when the APNs settings are missing: nothing is sent (the watcher logs that once). */
export class DisabledPushSender implements PushSender {
  readonly enabled = false;

  async send(): Promise<PushResult> {
    return { ok: false, status: 0, reason: 'Disabled', unregistered: false };
  }

  close(): void {}
}

export interface ApnsKey {
  keyId: string;
  teamId: string;
  /** The `.p8` file's contents. */
  privateKey: string;
}

export const APNS_HOSTS: Record<ApnsEnvironment, string> = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
};

/** How long one provider token is used. */
export const JWT_REUSE_MS = 50 * MINUTE_MS;
const REQUEST_TIMEOUT_MS = 10_000;

/** Reasons that mean the token will never work again. */
const DEAD_TOKEN_REASONS = new Set(['BadDeviceToken', 'Unregistered', 'ExpiredToken']);

/** Reasons that mean a token is not one of this app's, in this environment: a registration with it is refused. */
const FOREIGN_TOKEN_REASONS = new Set([...DEAD_TOKEN_REASONS, 'DeviceTokenNotForTopic']);

/** Whether APNs said the token is unusable for us (as opposed to a failure that may pass, or our own setup). */
export const isForeignToken = (result: PushResult): boolean =>
  !result.ok && (result.unregistered || (result.reason !== null && FOREIGN_TOKEN_REASONS.has(result.reason)));

export interface ApnsSenderOptions {
  key: ApnsKey;
  clock: Clock;
  logger?: Logger;
  /** Overrides the hosts (tests use a local HTTP/2 server). */
  hosts?: Record<ApnsEnvironment, string>;
}

export class ApnsSender implements PushSender {
  readonly enabled = true;
  private readonly key: ApnsKey;
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly hosts: Record<ApnsEnvironment, string>;
  private readonly sessions = new Map<string, ClientHttp2Session>();
  private jwt: { value: string; issuedAt: number } | null = null;
  private signing: Promise<string> | null = null;

  constructor(options: ApnsSenderOptions) {
    this.key = options.key;
    this.clock = options.clock;
    this.logger = options.logger ?? silentLogger;
    this.hosts = options.hosts ?? APNS_HOSTS;
  }

  async send(push: Push): Promise<PushResult> {
    let jwt: string;
    try {
      jwt = await this.providerToken();
    } catch (error) {
      this.logger.error({ err: (error as Error).name }, 'apns key could not be used');
      return { ok: false, status: 0, reason: 'KeyUnusable', unregistered: false };
    }
    const result = await this.post(push, jwt);
    // A refused provider token is renewed for the next push.
    if (!result.ok && result.status === 403 && (result.reason === 'ExpiredProviderToken' || result.reason === 'InvalidProviderToken')) {
      this.jwt = null;
    }
    return result;
  }

  close(): void {
    for (const session of this.sessions.values()) session.close();
    this.sessions.clear();
  }

  private async providerToken(): Promise<string> {
    const now = this.clock.now();
    if (this.jwt && now - this.jwt.issuedAt < JWT_REUSE_MS) return this.jwt.value;
    this.signing ??= (async () => {
      const key = await importPKCS8(this.key.privateKey, 'ES256');
      const value = await new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: this.key.keyId })
        .setIssuer(this.key.teamId)
        .setIssuedAt(Math.floor(now / 1000))
        .sign(key);
      this.jwt = { value, issuedAt: now };
      return value;
    })().finally(() => {
      this.signing = null;
    });
    return this.signing;
  }

  private session(origin: string): ClientHttp2Session {
    const existing = this.sessions.get(origin);
    if (existing && !existing.closed && !existing.destroyed) return existing;
    const session = connect(origin);
    const forget = (): void => {
      if (this.sessions.get(origin) === session) this.sessions.delete(origin);
    };
    session.on('error', (error) => {
      this.logger.warn({ err: error.message }, 'apns connection failed');
      forget();
    });
    session.on('goaway', forget);
    session.on('close', forget);
    // An idle connection must not keep the process alive.
    session.unref();
    this.sessions.set(origin, session);
    return session;
  }

  private post(push: Push, jwt: string): Promise<PushResult> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: PushResult): void => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      let request;
      try {
        request = this.session(this.hosts[push.environment]).request({
          ':method': 'POST',
          ':path': `/3/device/${push.token}`,
          authorization: `bearer ${jwt}`,
          'apns-push-type': push.pushType,
          'apns-topic': push.topic,
          'apns-priority': String(push.priority),
          'content-type': 'application/json',
        });
      } catch (error) {
        finish({ ok: false, status: 0, reason: (error as Error).name, unregistered: false });
        return;
      }
      let status = 0;
      const chunks: Buffer[] = [];
      request.setTimeout(REQUEST_TIMEOUT_MS, () => {
        request.close(constants.NGHTTP2_CANCEL);
        finish({ ok: false, status: 0, reason: 'Timeout', unregistered: false });
      });
      request.on('response', (headers) => {
        status = Number(headers[':status'] ?? 0);
      });
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        if (status === 200) return finish({ ok: true });
        let reason: string | null = null;
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { reason?: unknown };
          reason = typeof body.reason === 'string' ? body.reason : null;
        } catch {
          // No readable body.
        }
        finish({ ok: false, status, reason, unregistered: status === 410 || (reason !== null && DEAD_TOKEN_REASONS.has(reason)) });
      });
      request.on('error', (error) => finish({ ok: false, status: 0, reason: error.name, unregistered: false }));
      request.end(JSON.stringify(push.payload));
    });
  }
}
