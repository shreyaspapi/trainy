/**
 * "Share my trains": a traveller posts the trains they are taking and gets a
 * short code; friends enter the code once and keep seeing that traveller's
 * trains, including ones added later. No accounts.
 *
 * Creating a share also returns a random key. Only its holder (the owner's
 * phone) can change or delete the share; the server keeps just a hash of it.
 * A record holds a first name and trains, nothing else, and is never sent to
 * any upstream service.
 *
 * A trip is shown until three days after its date. A record is removed 45
 * days after its last update or its last trip, whichever is later.
 *
 * The owner's phone may also upload a passport summary. Only readers who
 * prove who they are (their own share code and key) see it: a friend the
 * owner has not hidden, or the owner. A hidden friend sees no trains and no
 * passport, and cannot tell that apart from a share with nothing to show.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  SHARE_CODE_ALPHABET,
  SHARE_CODE_LENGTH,
  SHARE_MAX_FOLLOWERS,
  type CreatedShare,
  type Share,
  type SharedTrip,
  type SharePassport,
  type StoredShare,
} from '../domain/contract.js';
import { AppError, BadRequestError, NotFoundError, RateLimitedError } from '../domain/errors.js';
import { addDays, istDateOf, toIstIso, type Clock } from '../domain/time.js';
import type { ShareRepository } from './ShareRepository.js';

export const SHARE_TRIP_DAYS = 3;
export const SHARE_IDLE_DAYS = 45;
/** Journeys cannot be booked this far ahead; refusing them keeps records from living forever. */
export const SHARE_MAX_DAYS_AHEAD = 366;

export interface ShareInput {
  name: string;
  trips: SharedTrip[];
  /**
   * The owner's passport summary. On update, `undefined` (left out, as older
   * app versions do) keeps the stored one and `null` removes it.
   */
  passport?: SharePassport | null | undefined;
}

/** Who is reading a share: their own share code and its key. */
export interface ShareViewer {
  code: string;
  key: string;
}

export interface ShareServiceOptions {
  repository: ShareRepository;
  clock: Clock;
  /** Returns a random integer in `[0, max)`. Injected so tests can pin the codes. */
  randomIndex?: (max: number) => number;
  /** Upper bound on stored records, as protection against someone filling the disk. */
  maxShares?: number;
}

const NOT_FOUND = 'That share code was not found or has expired.';

/** True once the IST calendar date is more than three days past the trip's date. */
export function isTripOver(trip: Pick<SharedTrip, 'date'>, nowMs: number): boolean {
  return istDateOf(nowMs) > addDays(trip.date, SHARE_TRIP_DAYS);
}

/** True 45 days after the later of the last update and the last trip. */
export function isShareExpired(share: Pick<StoredShare, 'updatedAt' | 'trips'>, nowMs: number): boolean {
  // Timestamps are written in IST, so their first ten characters are the IST date.
  let last = share.updatedAt.slice(0, 10);
  for (const trip of share.trips) if (trip.date > last) last = trip.date;
  return istDateOf(nowMs) > addDays(last, SHARE_IDLE_DAYS);
}

/** Who reads a share: its owner, a friend who proved their own code, a friend the owner hides from, or anyone. */
type Audience = 'owner' | 'friend' | 'hidden' | 'anonymous';

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

function keyMatches(share: StoredShare, key: string): boolean {
  const given = Buffer.from(hashKey(key), 'hex');
  const stored = Buffer.from(share.keyHash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
}

export class ShareService {
  private readonly repository: ShareRepository;
  private readonly clock: Clock;
  private readonly randomIndex: (max: number) => number;
  private readonly maxShares: number;

  constructor(options: ShareServiceOptions) {
    this.repository = options.repository;
    this.clock = options.clock;
    this.randomIndex = options.randomIndex ?? ((max) => randomInt(max));
    this.maxShares = options.maxShares ?? 10_000;
  }

  async create(input: ShareInput): Promise<CreatedShare> {
    const now = this.clock.now();
    const trips = this.cleanTrips(input.trips, now);

    await this.removeExpired(now);
    if ((await this.repository.list()).length >= this.maxShares) {
      throw new RateLimitedError('Too many trains are being shared right now. Please try again later.');
    }

    const key = randomBytes(32).toString('base64url');
    const stamp = toIstIso(now);
    const share: StoredShare = {
      code: await this.unusedCode(),
      name: input.name,
      trips,
      createdAt: stamp,
      updatedAt: stamp,
      keyHash: hashKey(key),
      ...(input.passport ? { passport: input.passport } : {}),
    };
    await this.repository.save(share);
    return { ...this.view(share, now, 'owner'), key };
  }

  /**
   * The share for `code`, without trips that are over; `NotFoundError` when it
   * does not exist or has expired. `viewer` is the reader's own share code and
   * key. When they check out, a friend the owner hides from gets no trips and
   * no passport, any other friend (and the owner) gets the passport too. A
   * viewer that does not check out is treated as anonymous, never refused:
   * trips, and `passport: null`.
   */
  async get(code: string, viewer?: ShareViewer): Promise<Share> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    return this.view(share, now, await this.audience(share, viewer, now));
  }

  /**
   * Replaces the name and trains, and the passport when one is sent (`null`
   * removes it). A wrong key is answered like an unknown code.
   */
  async update(code: string, key: string, input: ShareInput): Promise<Share> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    const { passport: _old, ...rest } = share;
    const passport = input.passport === undefined ? share.passport : (input.passport ?? undefined);
    const updated: StoredShare = {
      ...rest,
      name: input.name,
      trips: this.cleanTrips(input.trips, now),
      updatedAt: toIstIso(now),
      ...(passport ? { passport } : {}),
    };
    await this.repository.save(updated);
    return this.view(updated, now, 'owner');
  }

  /** Removes the share. Deleting a code that does not exist is not an error; a wrong key is. */
  async delete(code: string, key: string): Promise<void> {
    const share = await this.repository.get(code);
    if (!share) return;
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    await this.repository.delete(code);
  }

  /**
   * Records that the owner of `code` (proved by `key`) added `friendCode`, so
   * the friend's phone adds them back: adding someone's code makes you
   * friends both ways. Repeating it is harmless. A wrong key is answered like
   * an unknown code. The friend's share keeps its own expiry.
   */
  async follow(code: string, key: string, friendCode: string): Promise<void> {
    const now = this.clock.now();
    const mine = await this.find(code, now);
    if (!keyMatches(mine, key)) throw new NotFoundError(NOT_FOUND);
    if (friendCode === code) throw new BadRequestError("That's your own share code.");
    const friend = await this.find(friendCode, now);
    const followers = (friend.followers ?? []).filter((follower) => follower !== code);
    followers.push(code);
    await this.repository.save({ ...friend, followers: followers.slice(-SHARE_MAX_FOLLOWERS) });
  }

  /** Takes the owner of `code` off `friendCode`'s followers. Unknown codes are not an error; a wrong key is. */
  async unfollow(code: string, key: string, friendCode: string): Promise<void> {
    const now = this.clock.now();
    const mine = await this.find(code, now);
    if (!keyMatches(mine, key)) throw new NotFoundError(NOT_FOUND);
    const friend = await this.repository.get(friendCode);
    if (!friend?.followers?.includes(code)) return;
    await this.repository.save({ ...friend, followers: friend.followers.filter((follower) => follower !== code) });
  }

  /**
   * The owner of `code` takes `follower` off its list, so none of the
   * owner's phones adds them back. Unknown followers are not an error; a
   * wrong key is.
   */
  async removeFollower(code: string, key: string, follower: string): Promise<void> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    if (!share.followers?.includes(follower)) return;
    await this.repository.save({ ...share, followers: share.followers.filter((code) => code !== follower) });
  }

  /** Who added `code`, for its owner only, oldest first; codes that have lapsed are left out. */
  async followers(code: string, key: string): Promise<string[]> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    const live: string[] = [];
    for (const follower of share.followers ?? []) {
      const other = await this.repository.get(follower);
      if (other && !isShareExpired(other, now)) live.push(follower);
    }
    return live;
  }

  /**
   * Hides the owner's trains and passport from `friendCode`. Repeating it is
   * harmless; the friend's share need not exist. A wrong key is answered like
   * an unknown code.
   */
  async hide(code: string, key: string, friendCode: string): Promise<void> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    if (friendCode === code) throw new BadRequestError("That's your own share code.");
    if (share.hidden?.includes(friendCode)) return;
    const hidden = [...(share.hidden ?? []), friendCode];
    // Dropping the oldest would quietly show that friend everything again.
    if (hidden.length > SHARE_MAX_FOLLOWERS) throw new BadRequestError('You already hide your trains from as many friends as Trainy allows.');
    await this.repository.save({ ...share, hidden });
  }

  /** Shows the owner's trains and passport to `friendCode` again. Unknown codes are not an error; a wrong key is. */
  async unhide(code: string, key: string, friendCode: string): Promise<void> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    if (!share.hidden?.includes(friendCode)) return;
    await this.repository.save({ ...share, hidden: share.hidden.filter((hiddenCode) => hiddenCode !== friendCode) });
  }

  /** The friends `code` hides from, for its owner only (so their other phones can show the setting), oldest first. */
  async hidden(code: string, key: string): Promise<string[]> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    return [...(share.hidden ?? [])];
  }

  /** What a reader may see of `share`: everything, all but the passport, or nothing. */
  private async audience(share: StoredShare, viewer: ShareViewer | undefined, now: number): Promise<Audience> {
    if (!viewer) return 'anonymous';
    if (viewer.code === share.code) return keyMatches(share, viewer.key) ? 'owner' : 'anonymous';
    const own = await this.repository.get(viewer.code);
    if (!own || isShareExpired(own, now) || !keyMatches(own, viewer.key)) return 'anonymous';
    return share.hidden?.includes(viewer.code) ? 'hidden' : 'friend';
  }

  private async find(code: string, now: number): Promise<StoredShare> {
    const share = await this.repository.get(code);
    if (share && isShareExpired(share, now)) {
      await this.repository.delete(code);
      throw new NotFoundError(NOT_FOUND);
    }
    if (!share) throw new NotFoundError(NOT_FOUND);
    return share;
  }

  /** What a reader sees: no key hash, no finished trips, and the passport only for the owner and friends. */
  private view(share: StoredShare, now: number, audience: Audience): Share {
    const hidden = audience === 'hidden';
    const passport = audience === 'owner' || audience === 'friend' ? (share.passport ?? null) : null;
    return {
      code: share.code,
      name: share.name,
      trips: hidden ? [] : share.trips.filter((trip) => !isTripOver(trip, now)),
      createdAt: share.createdAt,
      updatedAt: share.updatedAt,
      passport,
    };
  }

  /**
   * Drops trips that are already over (the phone may still hold one that just
   * finished) and repeats, refuses ones implausibly far ahead, and sorts by date.
   */
  private cleanTrips(trips: SharedTrip[], now: number): SharedTrip[] {
    const latest = addDays(istDateOf(now), SHARE_MAX_DAYS_AHEAD);
    const seen = new Set<string>();
    const kept: SharedTrip[] = [];
    for (const trip of trips) {
      if (trip.date > latest) throw new BadRequestError('That journey is too far in the future to share.');
      const id = `${trip.trainNumber}|${trip.date}|${trip.fromCode}|${trip.toCode}`;
      if (isTripOver(trip, now) || seen.has(id)) continue;
      seen.add(id);
      kept.push({ trainNumber: trip.trainNumber, date: trip.date, fromCode: trip.fromCode, toCode: trip.toCode });
    }
    return kept.sort((a, b) => a.date.localeCompare(b.date) || a.trainNumber.localeCompare(b.trainNumber));
  }

  private async removeExpired(now: number): Promise<void> {
    for (const share of await this.repository.list()) {
      if (isShareExpired(share, now)) await this.repository.delete(share.code);
    }
  }

  private async unusedCode(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let code = '';
      for (let i = 0; i < SHARE_CODE_LENGTH; i += 1) {
        code += SHARE_CODE_ALPHABET[this.randomIndex(SHARE_CODE_ALPHABET.length)] ?? '';
      }
      if (code.length === SHARE_CODE_LENGTH && (await this.repository.get(code)) === null) return code;
    }
    throw new AppError('internal', 'Could not create a share code. Please try again.');
  }
}
