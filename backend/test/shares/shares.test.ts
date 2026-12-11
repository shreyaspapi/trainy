import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CreatedShareSchema,
  SHARE_CODE_ALPHABET,
  SHARE_MAX_FOLLOWERS,
  ShareSchema,
  StoredShareSchema,
  type SharePassport,
} from '../../src/domain/contract.js';
import { BadRequestError, NotFoundError, RateLimitedError } from '../../src/domain/errors.js';
import { JsonFileShareRepository, MemoryShareRepository } from '../../src/shares/ShareRepository.js';
import { ShareService, isShareExpired, isTripOver, type ShareInput } from '../../src/shares/ShareService.js';
import { TestClock } from '../helpers.js';

const NOW = '2026-12-09T10:00:00+05:30';
const rajdhani = { trainNumber: '12952', date: '2026-12-09', fromCode: 'NDLS', toCode: 'MMCT' };
const shatabdi = { trainNumber: '12002', date: '2026-12-20', fromCode: 'NDLS', toCode: 'RKMP' };
const input: ShareInput = { name: 'Aarav', trips: [shatabdi, rajdhani] };
const passport: SharePassport = {
  updatedAt: NOW,
  firstTrip: '2024-03-02',
  periods: [
    { key: 'all', trips: 14, distanceKm: 18250.5, minutes: 14400, stations: 31, states: 9, overnight: 6, delayedTrips: 5, delayMinutes: 212, knownDelays: 12 },
    { key: '2026', trips: 6, distanceKm: 7300, minutes: 5900, stations: 14, states: 5, overnight: 2, delayedTrips: 2, delayMinutes: 75, knownDelays: 6 },
  ],
  stationCodes: ['MMCT', 'NDLS', 'BRC'],
  recent: [{ month: '2026-11', trainNumber: '12951', trainName: 'Mumbai Rajdhani', fromCode: 'MMCT', toCode: 'NDLS', delayMinutes: 6, cancelled: false }],
};

/** Feeds the service a fixed list of alphabet indexes, then repeats the last one. */
const scripted = (...indexes: number[]) => {
  let position = 0;
  return () => indexes[Math.min(position++, indexes.length - 1)] ?? 0;
};

function setup(options: { now?: string; randomIndex?: (max: number) => number; maxShares?: number } = {}) {
  const clock = new TestClock(options.now ?? NOW);
  const repository = new MemoryShareRepository();
  const service = new ShareService({ repository, clock, randomIndex: options.randomIndex, maxShares: options.maxShares });
  return { clock, repository, service };
}

describe('ShareService', () => {
  it('creates a share with a code, a key and the trips sorted by date', async () => {
    const { service } = setup({ randomIndex: scripted(17, 5, 22, 0, 19, 29) });
    const created = await service.create(input);
    expect(created).toEqual({
      code: 'K7Q2MX',
      name: 'Aarav',
      trips: [rajdhani, shatabdi],
      createdAt: NOW,
      updatedAt: NOW,
      passport: null,
      key: created.key,
    });
    expect(CreatedShareSchema.parse(created)).toEqual(created);
  });

  it('returns the share without its key and never stores the key itself', async () => {
    const { service, repository } = setup();
    const { key, ...share } = await service.create(input);
    expect(await service.get(share.code)).toEqual(share);
    expect(ShareSchema.parse(await service.get(share.code))).toBeDefined();

    const stored = await repository.get(share.code);
    expect(StoredShareSchema.parse(stored)).toBeDefined();
    expect(JSON.stringify(stored)).not.toContain(key);
  });

  it('gives every share its own key', async () => {
    const { service } = setup();
    const keys = new Set<string>();
    for (let i = 0; i < 20; i += 1) keys.add((await service.create(input)).key);
    expect(keys.size).toBe(20);
  });

  it('answers not found for an unknown code', async () => {
    const { service } = setup();
    await expect(service.get('ZZZZZZ')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('allows an empty list of trains', async () => {
    const { service } = setup();
    expect((await service.create({ name: 'Aarav', trips: [] })).trips).toEqual([]);
  });

  describe('updates', () => {
    it('replace the name and trains with the right key', async () => {
      const { service, clock } = setup();
      const { code, key } = await service.create({ name: 'Aarav', trips: [rajdhani] });
      clock.set('2026-12-09T18:30:00+05:30');
      const updated = await service.update(code, key, { name: 'Aarav S', trips: [shatabdi] });
      expect(updated).toEqual({ code, name: 'Aarav S', trips: [shatabdi], createdAt: NOW, updatedAt: '2026-12-09T18:30:00+05:30', passport: null });
      expect(await service.get(code)).toEqual(updated);
    });

    it('are refused with a wrong key, as if the code did not exist', async () => {
      const { service } = setup();
      const other = await service.create(input);
      const { code } = await service.create(input);
      await expect(service.update(code, other.key, input)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.update('ZZZZZZ', other.key, input)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('friends both ways', () => {
    it('tells the friend who added their code, once, and only its owner can see that', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const priya = await service.create({ name: 'Priya', trips: [] });
      expect(await service.followers(aarav.code, aarav.key)).toEqual([]);

      await service.follow(priya.code, priya.key, aarav.code);
      await service.follow(priya.code, priya.key, aarav.code);
      expect(await service.followers(aarav.code, aarav.key)).toEqual([priya.code]);
      // Nobody else learns who follows Aarav, and friends still see only name and trains.
      await expect(service.followers(aarav.code, priya.key)).rejects.toBeInstanceOf(NotFoundError);
      expect(await service.get(aarav.code)).not.toHaveProperty('followers');

      await service.unfollow(priya.code, priya.key, aarav.code);
      expect(await service.followers(aarav.code, aarav.key)).toEqual([]);
      await expect(service.unfollow(priya.code, priya.key, 'ZZZZZZ')).resolves.toBeUndefined();
    });

    it('lets the owner take a follower off the list, and nobody else', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const priya = await service.create({ name: 'Priya', trips: [] });
      await service.follow(priya.code, priya.key, aarav.code);
      await expect(service.removeFollower(aarav.code, priya.key, priya.code)).rejects.toBeInstanceOf(NotFoundError);
      expect(await service.followers(aarav.code, aarav.key)).toEqual([priya.code]);

      await service.removeFollower(aarav.code, aarav.key, priya.code);
      expect(await service.followers(aarav.code, aarav.key)).toEqual([]);
      await expect(service.removeFollower(aarav.code, aarav.key, priya.code)).resolves.toBeUndefined();
    });

    it('needs the follower to own their code and the friend code to exist', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const priya = await service.create({ name: 'Priya', trips: [] });
      await expect(service.follow(priya.code, aarav.key, aarav.code)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.follow(priya.code, priya.key, 'ZZZZZZ')).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.follow(priya.code, priya.key, priya.code)).rejects.toBeInstanceOf(BadRequestError);
      expect(await service.followers(aarav.code, aarav.key)).toEqual([]);
    });

    it('keeps followers through updates, leaves the friend share expiry alone and drops lapsed followers', async () => {
      const { service, repository, clock } = setup();
      const aarav = await service.create({ name: 'Aarav', trips: [] });
      const priya = await service.create({ name: 'Priya', trips: [] });
      clock.set('2026-12-20T10:00:00+05:30');
      await service.update(aarav.code, aarav.key, { name: 'Aarav', trips: [] });
      await service.follow(priya.code, priya.key, aarav.code);
      expect((await repository.get(aarav.code))?.updatedAt).toBe('2026-12-20T10:00:00+05:30');
      await service.update(aarav.code, aarav.key, { name: 'Aarav M', trips: [] });
      expect(await service.followers(aarav.code, aarav.key)).toEqual([priya.code]);

      // Priya's share was last touched on 9 December: 45 days later it has lapsed.
      clock.set('2027-01-24T10:00:00+05:30');
      await service.update(aarav.code, aarav.key, { name: 'Aarav M', trips: [] });
      expect(await service.followers(aarav.code, aarav.key)).toEqual([]);
    });
  });

  describe('passports', () => {
    it('are stored on create and shown to the owner', async () => {
      const { service, repository } = setup();
      const created = await service.create({ ...input, passport });
      expect(created.passport).toEqual(passport);
      expect(CreatedShareSchema.parse(created)).toEqual(created);
      expect((await repository.get(created.code))?.passport).toEqual(passport);
      expect((await service.get(created.code, { code: created.code, key: created.key })).passport).toEqual(passport);
    });

    it('are kept when an update leaves them out, replaced when sent and removed with null', async () => {
      const { service, repository } = setup();
      const { code, key } = await service.create({ ...input, passport });
      expect((await service.update(code, key, input)).passport).toEqual(passport);
      expect((await repository.get(code))?.passport).toEqual(passport);

      const newer = { ...passport, stationCodes: ['SBC'] };
      expect((await service.update(code, key, { ...input, passport: newer })).passport).toEqual(newer);

      expect((await service.update(code, key, { ...input, passport: null })).passport).toBeNull();
      const stored = await repository.get(code);
      expect(stored).not.toHaveProperty('passport');
      expect(StoredShareSchema.parse(stored)).toBeDefined();
    });

    it('are shown to a friend who proves their own code, never to anyone else', async () => {
      const { service } = setup();
      const aarav = await service.create({ ...input, passport });
      const priya = await service.create({ name: 'Priya', trips: [] });

      const asPriya = await service.get(aarav.code, { code: priya.code, key: priya.key });
      expect(asPriya).toMatchObject({ trips: [rajdhani, shatabdi], passport });
      expect(ShareSchema.parse(asPriya)).toEqual(asPriya);

      // Anonymous, a wrong key, someone else's key, an unknown code: trips only, no passport, no error.
      for (const viewer of [undefined, { code: priya.code, key: aarav.key }, { code: 'ZZZZZZ', key: priya.key }, { code: aarav.code, key: priya.key }]) {
        const seen = await service.get(aarav.code, viewer);
        expect(seen.trips).toEqual([rajdhani, shatabdi]);
        expect(seen.passport).toBeNull();
      }
    });

    it('are null for a friend when none was uploaded', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const priya = await service.create({ name: 'Priya', trips: [] });
      expect((await service.get(aarav.code, { code: priya.code, key: priya.key })).passport).toBeNull();
    });

    it('are not shown through a viewer share that has expired', async () => {
      const { service, clock } = setup();
      const priya = await service.create({ name: 'Priya', trips: [] });
      clock.set('2027-01-20T10:00:00+05:30');
      const aarav = await service.create({ ...input, trips: [], passport });
      clock.set('2027-01-24T10:00:00+05:30');
      expect((await service.get(aarav.code, { code: priya.code, key: priya.key })).passport).toBeNull();
    });
  });

  describe('hidden friends', () => {
    it('see no trips and no passport, while other friends and anonymous readers are unaffected', async () => {
      const { service } = setup();
      const aarav = await service.create({ ...input, passport });
      const priya = await service.create({ name: 'Priya', trips: [] });
      const kabir = await service.create({ name: 'Kabir', trips: [] });

      await service.hide(aarav.code, aarav.key, priya.code);
      const asPriya = await service.get(aarav.code, { code: priya.code, key: priya.key });
      expect(asPriya).toEqual({ code: aarav.code, name: 'Aarav', trips: [], createdAt: NOW, updatedAt: NOW, passport: null });
      expect((await service.get(aarav.code, { code: kabir.code, key: kabir.key })).passport).toEqual(passport);
      expect((await service.get(aarav.code)).trips).toEqual([rajdhani, shatabdi]);
      // The owner still sees everything.
      expect((await service.get(aarav.code, { code: aarav.code, key: aarav.key })).trips).toHaveLength(2);

      await service.unhide(aarav.code, aarav.key, priya.code);
      expect((await service.get(aarav.code, { code: priya.code, key: priya.key })).passport).toEqual(passport);
    });

    it('are listed for the owner only, without repeats, and survive updates', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const priya = await service.create({ name: 'Priya', trips: [] });
      await service.hide(aarav.code, aarav.key, priya.code);
      await service.hide(aarav.code, aarav.key, priya.code);
      await service.hide(aarav.code, aarav.key, 'ZZZZZZ');
      expect(await service.hidden(aarav.code, aarav.key)).toEqual([priya.code, 'ZZZZZZ']);
      await service.update(aarav.code, aarav.key, { name: 'Aarav', trips: [] });
      expect(await service.hidden(aarav.code, aarav.key)).toEqual([priya.code, 'ZZZZZZ']);
      expect(await service.get(aarav.code)).not.toHaveProperty('hidden');

      await expect(service.hidden(aarav.code, priya.key)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.hide(aarav.code, priya.key, priya.code)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.unhide(aarav.code, priya.key, priya.code)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.hide(aarav.code, aarav.key, aarav.code)).rejects.toBeInstanceOf(BadRequestError);

      await service.unhide(aarav.code, aarav.key, 'ZZZZZZ');
      await expect(service.unhide(aarav.code, aarav.key, 'YYYYYY')).resolves.toBeUndefined();
      expect(await service.hidden(aarav.code, aarav.key)).toEqual([priya.code]);
    });

    it('are capped like followers, refusing more rather than showing the oldest again', async () => {
      const { service } = setup();
      const aarav = await service.create(input);
      const codes = Array.from({ length: SHARE_MAX_FOLLOWERS + 2 }, (_, index) => {
        let code = '';
        for (let rest = index, digit = 0; digit < 6; digit += 1, rest = Math.floor(rest / 32)) code += SHARE_CODE_ALPHABET[rest % 32];
        return code;
      }).filter((code) => code !== aarav.code).slice(0, SHARE_MAX_FOLLOWERS + 1);
      for (const code of codes.slice(0, SHARE_MAX_FOLLOWERS)) await service.hide(aarav.code, aarav.key, code);
      await expect(service.hide(aarav.code, aarav.key, codes.at(-1)!)).rejects.toBeInstanceOf(BadRequestError);
      // Hiding someone already hidden is still fine when full.
      await expect(service.hide(aarav.code, aarav.key, codes[0]!)).resolves.toBeUndefined();
      const hidden = await service.hidden(aarav.code, aarav.key);
      expect(hidden).toHaveLength(SHARE_MAX_FOLLOWERS);
      expect(hidden).toContain(codes[0]);
      expect(hidden).not.toContain(codes.at(-1));
    });
  });

  describe('deleting', () => {
    it('needs the key, and deleting twice is not an error', async () => {
      const { service } = setup();
      const other = await service.create(input);
      const { code, key } = await service.create(input);
      await expect(service.delete(code, other.key)).rejects.toBeInstanceOf(NotFoundError);
      expect(await service.get(code)).toBeDefined();

      await service.delete(code, key);
      await expect(service.get(code)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.delete(code, key)).resolves.toBeUndefined();
    });
  });

  describe('trips', () => {
    it('are shown until three days after their date, judged on IST calendar dates', () => {
      expect(isTripOver(rajdhani, Date.parse('2026-12-09T00:00:00+05:30'))).toBe(false);
      expect(isTripOver(rajdhani, Date.parse('2026-12-12T23:59:59+05:30'))).toBe(false);
      expect(isTripOver(rajdhani, Date.parse('2026-12-13T00:00:00+05:30'))).toBe(true);
      // 20:00 UTC on the 12th is already 01:30 on the 13th in India.
      expect(isTripOver(rajdhani, Date.parse('2026-12-12T20:00:00Z'))).toBe(true);
    });

    it('drop out of the share once over, while later ones stay', async () => {
      const { service, clock } = setup();
      const { code } = await service.create(input);
      clock.set('2026-12-13T00:00:00+05:30');
      expect((await service.get(code)).trips).toEqual([shatabdi]);
    });

    it('that are already over or repeated are left out when saving', async () => {
      const { service } = setup();
      const old = { ...rajdhani, date: '2026-12-05' };
      expect((await service.create({ name: 'Aarav', trips: [old, rajdhani, rajdhani] })).trips).toEqual([rajdhani]);
    });

    it('implausibly far ahead are refused', async () => {
      const { service } = setup();
      await expect(service.create({ name: 'Aarav', trips: [{ ...rajdhani, date: '2027-12-10' }] })).resolves.toBeDefined();
      await expect(service.create({ name: 'Aarav', trips: [{ ...rajdhani, date: '2027-12-11' }] })).rejects.toBeInstanceOf(BadRequestError);
    });
  });

  describe('expiry: 45 days after the last update or the last trip', () => {
    it('counts from whichever is later', () => {
      const share = { updatedAt: NOW, trips: [rajdhani] };
      expect(isShareExpired(share, Date.parse('2027-01-23T23:59:00+05:30'))).toBe(false);
      expect(isShareExpired(share, Date.parse('2027-01-24T00:00:00+05:30'))).toBe(true);
      expect(isShareExpired({ ...share, trips: [shatabdi] }, Date.parse('2027-01-24T00:00:00+05:30'))).toBe(false);
      expect(isShareExpired({ ...share, trips: [shatabdi] }, Date.parse('2027-02-04T00:00:00+05:30'))).toBe(true);
    });

    it('hides and removes an expired share, and an update keeps one alive', async () => {
      const { service, clock, repository } = setup();
      const kept = await service.create({ name: 'Aarav', trips: [] });
      const lapsed = await service.create({ name: 'Diya', trips: [] });

      clock.set('2027-01-20T10:00:00+05:30');
      await service.update(kept.code, kept.key, { name: 'Aarav', trips: [] });

      clock.set('2027-01-24T00:00:00+05:30');
      await expect(service.get(lapsed.code)).rejects.toBeInstanceOf(NotFoundError);
      expect((await repository.list()).map((share) => share.code)).toEqual([kept.code]);
      expect((await service.get(kept.code)).name).toBe('Aarav');
    });

    it('sweeps expired shares when a new one is created', async () => {
      const { service, clock, repository } = setup();
      const old = await service.create({ name: 'Aarav', trips: [] });
      clock.set('2027-03-01T09:00:00+05:30');
      const fresh = await service.create({ name: 'Diya', trips: [] });
      expect((await repository.list()).map((share) => share.code)).toEqual([fresh.code]);
      expect(await repository.get(old.code)).toBeNull();
    });
  });

  describe('codes', () => {
    it('are 6 characters from an alphabet without 0, O, 1 or I', async () => {
      expect(SHARE_CODE_ALPHABET).toHaveLength(32);
      for (const confusing of ['0', 'O', '1', 'I']) expect(SHARE_CODE_ALPHABET).not.toContain(confusing);

      const { service } = setup(); // real randomness
      const codes = new Set<string>();
      for (let i = 0; i < 300; i += 1) {
        const { code } = await service.create(input);
        expect(code).toMatch(/^[2-9A-HJ-NP-Z]{6}$/);
        codes.add(code);
      }
      expect(codes.size).toBe(300);
    });

    it('are drawn again when one is already taken', async () => {
      // First code: all index 0 ("222222"). Second attempt repeats it, third differs.
      const { service } = setup({ randomIndex: scripted(...Array(12).fill(0), 1) });
      const first = await service.create(input);
      const second = await service.create(input);
      expect(first.code).toBe('222222');
      expect(second.code).toBe('333333');
    });

    it('give up cleanly if no free code can be found', async () => {
      const { service } = setup({ randomIndex: () => 0 });
      await service.create(input);
      await expect(service.create(input)).rejects.toMatchObject({ code: 'internal' });
    });
  });

  it('caps the number of stored shares', async () => {
    const { service } = setup({ maxShares: 2 });
    await service.create(input);
    await service.create(input);
    await expect(service.create(input)).rejects.toBeInstanceOf(RateLimitedError);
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

  it('keeps shares across restarts, keys included', async () => {
    const clock = new TestClock(NOW);
    const before = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    const kept = await before.create(input);
    const removed = await before.create({ ...input, name: 'Diya' });
    await before.delete(removed.code, removed.key);

    const onDisk = JSON.parse(readFileSync(file, 'utf8'));
    expect(onDisk.map((share: { code: string }) => share.code)).toEqual([kept.code]);

    const after = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    const { key, ...share } = kept;
    expect(await after.get(kept.code)).toEqual(share);
    await expect(after.update(kept.code, key, { name: 'Aarav', trips: [] })).resolves.toBeDefined();
    await expect(after.get(removed.code)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('starts empty when the file is missing or damaged, and drops records that do not fit the contract', async () => {
    expect(await new JsonFileShareRepository(file).list()).toEqual([]);

    writeFileSync(file, 'not json at all');
    expect(await new JsonFileShareRepository(file).list()).toEqual([]);

    const good = { code: 'K7Q2MX', name: 'Aarav', trips: [rajdhani], createdAt: NOW, updatedAt: NOW, keyHash: 'a'.repeat(64) };
    const oneTrainFormat = { code: 'K7Q2MY', name: 'Aarav', ...rajdhani, createdAt: NOW };
    writeFileSync(file, JSON.stringify([good, { ...good, code: 'O0I1AA' }, oneTrainFormat, { code: 'ABCDEF' }, 'junk']));
    expect(await new JsonFileShareRepository(file).list()).toEqual([good]);
  });

  it('hands out copies, so callers cannot change stored records by accident', async () => {
    const repository = new MemoryShareRepository();
    await repository.save({
      code: 'K7Q2MX',
      name: 'Aarav',
      trips: [rajdhani],
      createdAt: NOW,
      updatedAt: NOW,
      keyHash: 'a'.repeat(64),
      passport: structuredClone(passport),
      hidden: ['K7Q2MY'],
    });
    const copy = await repository.get('K7Q2MX');
    copy!.name = 'Changed';
    copy!.trips[0]!.date = '2030-01-01';
    copy!.passport!.stationCodes.push('SBC');
    copy!.passport!.periods[0]!.trips = 99;
    copy!.hidden!.push('K7Q2MZ');
    const again = await repository.get('K7Q2MX');
    expect(again?.name).toBe('Aarav');
    expect(again?.trips[0]?.date).toBe('2026-12-09');
    expect(again?.passport).toEqual(passport);
    expect(again?.hidden).toEqual(['K7Q2MY']);
  });

  it('keeps passports and hidden friends across restarts', async () => {
    const clock = new TestClock(NOW);
    const before = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    const aarav = await before.create({ ...input, passport });
    await before.hide(aarav.code, aarav.key, 'K7Q2MY');
    const after = new ShareService({ repository: new JsonFileShareRepository(file), clock });
    expect((await after.get(aarav.code, { code: aarav.code, key: aarav.key })).passport).toEqual(passport);
    expect(await after.hidden(aarav.code, aarav.key)).toEqual(['K7Q2MY']);
  });
});
