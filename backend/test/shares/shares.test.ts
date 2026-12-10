import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHARE_CODE_ALPHABET, ShareSchema } from '../../src/domain/contract.js';
import { BadRequestError, NotFoundError, RateLimitedError } from '../../src/domain/errors.js';
import { JsonFileShareRepository, MemoryShareRepository } from '../../src/shares/ShareRepository.js';
import { ShareService, isShareExpired, type NewShare } from '../../src/shares/ShareService.js';
import { TestClock } from '../helpers.js';

const trip: NewShare = { name: 'Aarav', trainNumber: '12952', date: '2026-12-09', fromCode: 'NDLS', toCode: 'MMCT' };

/** Feeds the service a fixed list of alphabet indexes, then repeats the last one. */
const scripted = (...indexes: number[]) => {
  let position = 0;
  return () => indexes[Math.min(position++, indexes.length - 1)] ?? 0;
};

function setup(options: { now?: string; randomIndex?: (max: number) => number; maxShares?: number } = {}) {
  const clock = new TestClock(options.now ?? '2026-12-09T10:00:00+05:30');
  const repository = new MemoryShareRepository();
  const service = new ShareService({ repository, clock, randomIndex: options.randomIndex, maxShares: options.maxShares });
  return { clock, repository, service };
}

describe('ShareService', () => {
  it('creates a record with a code and a creation time', async () => {
    const { service } = setup({ randomIndex: scripted(17, 5, 22, 0, 19, 29) });
    const share = await service.create(trip);
    expect(share).toEqual({ code: 'K7Q2MX', ...trip, createdAt: '2026-12-09T10:00:00+05:30' });
    expect(ShareSchema.parse(share)).toEqual(share);
  });

  it('returns the record by code until it is deleted', async () => {
    const { service } = setup();
    const share = await service.create(trip);
    expect(await service.get(share.code)).toEqual(share);

    await service.delete(share.code);
    await expect(service.get(share.code)).rejects.toBeInstanceOf(NotFoundError);
    // Deleting again is not an error.
    await expect(service.delete(share.code)).resolves.toBeUndefined();
  });

  it('answers not found for an unknown code', async () => {
    const { service } = setup();
    await expect(service.get('ZZZZZZ')).rejects.toBeInstanceOf(NotFoundError);
  });

  describe('codes', () => {
    it('are 6 characters from an alphabet without 0, O, 1 or I', async () => {
      expect(SHARE_CODE_ALPHABET).toHaveLength(32);
      for (const confusing of ['0', 'O', '1', 'I']) expect(SHARE_CODE_ALPHABET).not.toContain(confusing);

      const { service } = setup(); // real randomness
      const codes = new Set<string>();
      for (let i = 0; i < 300; i += 1) {
        const { code } = await service.create(trip);
        expect(code).toMatch(/^[2-9A-HJ-NP-Z]{6}$/);
        codes.add(code);
      }
      expect(codes.size).toBe(300);
    });

    it('are drawn again when one is already taken', async () => {
      // First code: all index 0 ("222222"). Second attempt repeats it, third differs.
      const { service } = setup({ randomIndex: scripted(...Array(12).fill(0), 1) });
      const first = await service.create(trip);
      const second = await service.create(trip);
      expect(first.code).toBe('222222');
      expect(second.code).toBe('333333');
    });

    it('give up cleanly if no free code can be found', async () => {
      const { service } = setup({ randomIndex: () => 0 });
      await service.create(trip);
      await expect(service.create(trip)).rejects.toMatchObject({ code: 'internal' });
    });
  });

  describe('expiry: three days after the journey date', () => {
    it('is judged on IST calendar dates', () => {
      const share = { date: '2026-12-09' };
      expect(isShareExpired(share, Date.parse('2026-12-09T00:00:00+05:30'))).toBe(false);
      expect(isShareExpired(share, Date.parse('2026-12-12T23:59:59+05:30'))).toBe(false);
      expect(isShareExpired(share, Date.parse('2026-12-13T00:00:00+05:30'))).toBe(true);
      // 20:00 UTC on the 12th is already 01:30 on the 13th in India.
      expect(isShareExpired(share, Date.parse('2026-12-12T20:00:00Z'))).toBe(true);
    });

    it('hides and removes a record once it has expired', async () => {
      const { service, clock, repository } = setup();
      const share = await service.create(trip);

      clock.set('2026-12-12T23:59:00+05:30');
      expect(await service.get(share.code)).toEqual(share);

      clock.set('2026-12-13T00:00:00+05:30');
      await expect(service.get(share.code)).rejects.toBeInstanceOf(NotFoundError);
      expect(await repository.list()).toEqual([]);
    });

    it('sweeps expired records when a new one is created', async () => {
      const { service, clock, repository } = setup();
      const old = await service.create(trip);
      clock.set('2026-12-20T09:00:00+05:30');
      const fresh = await service.create({ ...trip, date: '2026-12-20' });
      expect((await repository.list()).map((share) => share.code)).toEqual([fresh.code]);
      expect(await repository.get(old.code)).toBeNull();
    });

    it('refuses journeys that have already expired or are implausibly far ahead', async () => {
      const { service } = setup({ now: '2026-12-09T10:00:00+05:30' });
      await expect(service.create({ ...trip, date: '2026-12-06' })).resolves.toBeDefined();
      await expect(service.create({ ...trip, date: '2026-12-05' })).rejects.toBeInstanceOf(BadRequestError);
      await expect(service.create({ ...trip, date: '2027-12-10' })).resolves.toBeDefined();
      await expect(service.create({ ...trip, date: '2027-12-11' })).rejects.toBeInstanceOf(BadRequestError);
    });
  });

  it('caps the number of stored records', async () => {
    const { service } = setup({ maxShares: 2 });
    await service.create(trip);
    await service.create(trip);
    await expect(service.create(trip)).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('JsonFileShareRepository', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'trainy-shares-'));
    file = join(dir, 'shares.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps records across restarts', async () => {
    const clock = new TestClock('2026-12-09T10:00:00+05:30');
    const before = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    const kept = await before.create(trip);
    const removed = await before.create({ ...trip, name: 'Diya' });
    await before.delete(removed.code);

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual([kept]);

    const after = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    expect(await after.get(kept.code)).toEqual(kept);
    await expect(after.get(removed.code)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('starts empty when the file is missing or damaged, and drops records that do not fit the contract', async () => {
    expect(await new JsonFileShareRepository(file).list()).toEqual([]);

    writeFileSync(file, 'not json at all');
    expect(await new JsonFileShareRepository(file).list()).toEqual([]);

    const good = { code: 'K7Q2MX', ...trip, createdAt: '2026-12-09T10:00:00+05:30' };
    writeFileSync(file, JSON.stringify([good, { ...good, code: 'O0I1AA' }, { code: 'ABCDEF' }, 'junk']));
    expect(await new JsonFileShareRepository(file).list()).toEqual([good]);
  });

  it('hands out copies, so callers cannot change stored records by accident', async () => {
    const repository = new MemoryShareRepository();
    const share = { code: 'K7Q2MX', ...trip, createdAt: '2026-12-09T10:00:00+05:30' };
    await repository.insert(share);
    const copy = await repository.get('K7Q2MX');
    copy!.name = 'Changed';
    expect((await repository.get('K7Q2MX'))?.name).toBe('Aarav');
  });
});
