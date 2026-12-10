/**
 * "Share my trip": a traveller posts the trip they are on and gets a short
 * code; a friend opens the code and follows the same train. No accounts.
 *
 * A record holds a first name and a train, nothing else, and is never sent to
 * any upstream service. Records expire three days after the journey date.
 */
import { randomInt } from 'node:crypto';
import { SHARE_CODE_ALPHABET, SHARE_CODE_LENGTH, type Share } from '../domain/contract.js';
import { AppError, BadRequestError, NotFoundError, RateLimitedError } from '../domain/errors.js';
import { addDays, istDateOf, toIstIso, type Clock } from '../domain/time.js';
import type { ShareRepository } from './ShareRepository.js';

export const SHARE_EXPIRY_DAYS = 3;
/** Journeys cannot be booked this far ahead; refusing them keeps records from living forever. */
export const SHARE_MAX_DAYS_AHEAD = 366;

export type NewShare = Omit<Share, 'code' | 'createdAt'>;

export interface ShareServiceOptions {
  repository: ShareRepository;
  clock: Clock;
  /** Returns a random integer in `[0, max)`. Injected so tests can pin the codes. */
  randomIndex?: (max: number) => number;
  /** Upper bound on stored records, as protection against someone filling the disk. */
  maxShares?: number;
}

/** True once the IST calendar date is more than three days past the journey date. */
export function isShareExpired(share: Pick<Share, 'date'>, nowMs: number): boolean {
  return istDateOf(nowMs) > addDays(share.date, SHARE_EXPIRY_DAYS);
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

  async create(input: NewShare): Promise<Share> {
    const now = this.clock.now();
    if (isShareExpired(input, now)) throw new BadRequestError('That journey is too far in the past to share.');
    if (input.date > addDays(istDateOf(now), SHARE_MAX_DAYS_AHEAD)) {
      throw new BadRequestError('That journey is too far in the future to share.');
    }

    await this.removeExpired(now);
    if ((await this.repository.list()).length >= this.maxShares) {
      throw new RateLimitedError('Too many trips are being shared right now. Please try again later.');
    }

    const share: Share = { code: await this.unusedCode(), ...input, createdAt: toIstIso(now) };
    await this.repository.insert(share);
    return share;
  }

  /** The record for `code`; `NotFoundError` when it does not exist or has expired. */
  async get(code: string): Promise<Share> {
    const share = await this.repository.get(code);
    if (share && isShareExpired(share, this.clock.now())) {
      await this.repository.delete(code);
      throw new NotFoundError('That shared trip was not found or has expired.');
    }
    if (!share) throw new NotFoundError('That shared trip was not found or has expired.');
    return share;
  }

  /** Removes the record. Deleting a code that does not exist is not an error. */
  async delete(code: string): Promise<void> {
    await this.repository.delete(code);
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
