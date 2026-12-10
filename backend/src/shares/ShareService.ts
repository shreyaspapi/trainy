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
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  SHARE_CODE_ALPHABET,
  SHARE_CODE_LENGTH,
  SHARE_MAX_FOLLOWERS,
  type CreatedShare,
  type Share,
  type SharedTrip,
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
    };
    await this.repository.save(share);
    return { ...this.view(share, now), key };
  }

  /** The share for `code`, without trips that are over; `NotFoundError` when it does not exist or has expired. */
  async get(code: string): Promise<Share> {
    const now = this.clock.now();
    return this.view(await this.find(code, now), now);
  }

  /** Replaces the name and trains. A wrong key is answered like an unknown code. */
  async update(code: string, key: string, input: ShareInput): Promise<Share> {
    const now = this.clock.now();
    const share = await this.find(code, now);
    if (!keyMatches(share, key)) throw new NotFoundError(NOT_FOUND);
    const updated: StoredShare = { ...share, name: input.name, trips: this.cleanTrips(input.trips, now), updatedAt: toIstIso(now) };
    await this.repository.save(updated);
    return this.view(updated, now);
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

  private async find(code: string, now: number): Promise<StoredShare> {
    const share = await this.repository.get(code);
    if (share && isShareExpired(share, now)) {
      await this.repository.delete(code);
      throw new NotFoundError(NOT_FOUND);
    }
    if (!share) throw new NotFoundError(NOT_FOUND);
    return share;
  }

  /** What a friend sees: no key hash, no finished trips. */
  private view(share: StoredShare, now: number): Share {
    return {
      code: share.code,
      name: share.name,
      trips: share.trips.filter((trip) => !isTripOver(trip, now)),
      createdAt: share.createdAt,
      updatedAt: share.updatedAt,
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
