/**
 * Accounts for people who sign in with Apple, so their trains, friends,
 * passport and share code follow them to a new phone.
 *
 * - Signing in checks Apple's identity token and finds or creates the account
 *   for that Apple user. No email or name is stored with the account.
 * - Each sign-in gets a random session token; only its SHA-256 is kept.
 *   Sessions unused for 180 days stop working; at most 10 per account.
 * - The app's data is stored as one document, replaced on every save.
 * - Deleting the account removes everything, deletes the user's share and,
 *   when configured, revokes Apple's grant.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Account, Session, SyncData, Synced } from '../domain/contract.js';
import { UnauthorizedError } from '../domain/errors.js';
import { toIstIso, type Clock } from '../domain/time.js';
import type { ShareService } from '../shares/ShareService.js';
import type { AccountRepository, StoredAccount } from './AccountRepository.js';
import type { AppleIdentityVerifier, AppleTokenRevoker } from './AppleIdentity.js';

export const SESSION_IDLE_DAYS = 180;
export const MAX_SESSIONS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
/** `lastUsedAt` is written at most this often, so reads don't turn into disk writes. */
const TOUCH_EVERY_MS = 6 * 60 * 60 * 1000;

export interface AccountServiceOptions {
  repository: AccountRepository;
  verifier: AppleIdentityVerifier;
  /** Omit when no Sign in with Apple key is configured. */
  revoker?: AppleTokenRevoker;
  shares: ShareService;
  clock: Clock;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class AccountService {
  constructor(private readonly options: AccountServiceOptions) {}

  private get repository() {
    return this.options.repository;
  }

  async signInWithApple(identityToken: string, authorizationCode?: string): Promise<Session> {
    const identity = await this.options.verifier.verify(identityToken);
    const now = this.options.clock.now();
    const stamp = toIstIso(now);

    const existing = await this.repository.findByAppleSub(identity.sub);
    const account: StoredAccount = existing ?? {
      id: randomUUID(),
      appleSub: identity.sub,
      createdAt: stamp,
      sessions: [],
      appleRefreshToken: null,
      clientId: identity.audience,
      data: null,
      dataUpdatedAt: null,
    };

    // The token's audience is the client the code was issued to: the bundle ID
    // on iOS, the Services ID for the web flow (Android). The refresh token can
    // only be revoked by that same client, so the two are stored together.
    if (authorizationCode && this.options.revoker && !account.appleRefreshToken) {
      const refreshToken = await this.options.revoker.refreshTokenFor(authorizationCode, identity.audience);
      if (refreshToken) {
        account.appleRefreshToken = refreshToken;
        account.clientId = identity.audience;
      }
    }

    const token = randomBytes(32).toString('base64url');
    const live = account.sessions.filter((session) => now - Date.parse(session.lastUsedAt) <= SESSION_IDLE_DAYS * DAY_MS);
    account.sessions = [...live, { hash: hashToken(token), createdAt: stamp, lastUsedAt: stamp }].slice(-MAX_SESSIONS);
    await this.repository.save(account);

    return { token, account: this.view(account), isNew: existing === null };
  }

  /** The account behind a bearer token; `UnauthorizedError` when there is none or it went stale. */
  async authenticate(token: string | undefined): Promise<StoredAccount> {
    if (!token) throw new UnauthorizedError('Please sign in.');
    const sessionHash = hashToken(token);
    const account = await this.repository.findBySessionHash(sessionHash);
    const session = account?.sessions.find((candidate) => candidate.hash === sessionHash);
    const now = this.options.clock.now();
    if (!account || !session) throw new UnauthorizedError();
    if (now - Date.parse(session.lastUsedAt) > SESSION_IDLE_DAYS * DAY_MS) {
      account.sessions = account.sessions.filter((candidate) => candidate !== session);
      await this.repository.save(account);
      throw new UnauthorizedError();
    }
    if (now - Date.parse(session.lastUsedAt) > TOUCH_EVERY_MS) {
      session.lastUsedAt = toIstIso(now);
      await this.repository.save(account);
    }
    return account;
  }

  view(account: StoredAccount): Account {
    return { id: account.id, createdAt: account.createdAt };
  }

  synced(account: StoredAccount): Synced {
    return { data: account.data, updatedAt: account.dataUpdatedAt };
  }

  async saveData(account: StoredAccount, data: SyncData): Promise<Synced> {
    account.data = data;
    account.dataUpdatedAt = toIstIso(this.options.clock.now());
    await this.repository.save(account);
    return this.synced(account);
  }

  /** Ends the session behind `token` only. */
  async signOut(token: string): Promise<void> {
    const account = await this.authenticate(token);
    const sessionHash = hashToken(token);
    account.sessions = account.sessions.filter((session) => session.hash !== sessionHash);
    await this.repository.save(account);
  }

  /** Removes the account and everything stored with it. */
  async delete(account: StoredAccount): Promise<void> {
    const share = account.data?.myShare;
    if (share) {
      await this.options.shares.delete(share.code, share.key).catch(() => {
        // Already gone, or the key no longer matches: nothing left to remove.
      });
    }
    await this.repository.delete(account.id);
    if (account.appleRefreshToken && this.options.revoker) {
      await this.options.revoker.revoke(account.appleRefreshToken, account.clientId);
    }
  }
}
