import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestError,
  NotFoundError,
  RateLimitedError,
  UpstreamUnavailableError,
} from '../../src/domain/errors.js';
import { CachedFetcher } from '../../src/services/CachedFetcher.js';
import { MemoryCache } from '../../src/services/cache.js';
import { DAY, HOUR, MINUTE, SECOND, TestClock } from '../helpers.js';

const START = '2026-12-10T12:00:00+05:30';

describe('MemoryCache', () => {
  it('stores a value with its fetch time and expiry', () => {
    const clock = new TestClock(START);
    const cache = new MemoryCache({ clock });
    cache.set('k', { a: 1 }, MINUTE);
    expect(cache.get('k')).toEqual({ value: { a: 1 }, storedAt: clock.now(), expiresAt: clock.now() + MINUTE });
    expect(cache.get('other')).toBeUndefined();
  });

  it('still returns an expired entry, so it can be served stale', () => {
    const clock = new TestClock(START);
    const cache = new MemoryCache({ clock });
    cache.set('k', 'v', MINUTE);
    clock.advance(2 * HOUR);
    const entry = cache.get<string>('k');
    expect(entry?.value).toBe('v');
    expect(clock.now()).toBeGreaterThan(entry!.expiresAt);
  });

  it('forgets an entry once it is too old even for stale use', () => {
    const clock = new TestClock(START);
    const cache = new MemoryCache({ clock, staleRetentionMs: DAY });
    cache.set('k', 'v', MINUTE);
    clock.advance(DAY + MINUTE - 1);
    expect(cache.get('k')).toBeDefined();
    clock.advance(1);
    expect(cache.get('k')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('drops the oldest entries beyond the size limit', () => {
    const cache = new MemoryCache({ clock: new TestClock(START), maxEntries: 2 });
    cache.set('a', 1, MINUTE);
    cache.set('b', 2, MINUTE);
    cache.set('a', 3, MINUTE); // refreshed, so "b" is now the oldest
    cache.set('c', 4, MINUTE);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get<number>('a')?.value).toBe(3);
    expect(cache.get<number>('c')?.value).toBe(4);
  });

  it('deletes', () => {
    const cache = new MemoryCache({ clock: new TestClock(START) });
    cache.set('k', 'v', MINUTE);
    cache.delete('k');
    expect(cache.get('k')).toBeUndefined();
  });
});

describe('CachedFetcher', () => {
  const setup = (options: { maxTtlMs?: number; failureBackoffMs?: number } = {}) => {
    const clock = new TestClock(START);
    const fetcher = new CachedFetcher({ cache: new MemoryCache({ clock }), clock, ...options });
    return { clock, fetcher };
  };

  it('calls the loader on a miss and serves the cache on a hit', async () => {
    const { clock, fetcher } = setup();
    const load = vi.fn().mockResolvedValue('fresh');

    const first = await fetcher.fetch('k', MINUTE, load);
    expect(first).toEqual({ value: 'fresh', fetchedAt: clock.now(), cached: false, stale: false });

    clock.advance(30 * SECOND);
    const second = await fetcher.fetch('k', MINUTE, load);
    expect(second).toEqual({ value: 'fresh', fetchedAt: first.fetchedAt, cached: true, stale: false });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reloads once the TTL has passed', async () => {
    const { clock, fetcher } = setup();
    const load = vi.fn().mockResolvedValueOnce('one').mockResolvedValueOnce('two');

    await fetcher.fetch('k', MINUTE, load);
    clock.advance(MINUTE - 1);
    expect((await fetcher.fetch('k', MINUTE, load)).value).toBe('one');
    clock.advance(1);
    const reloaded = await fetcher.fetch('k', MINUTE, load);
    expect(reloaded).toEqual({ value: 'two', fetchedAt: clock.now(), cached: false, stale: false });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the upstream fails', new UpstreamUnavailableError()],
    ['the budget is exhausted', new RateLimitedError()],
  ])('serves the expired value, marked stale, when %s', async (_name, failure) => {
    const { clock, fetcher } = setup();
    const load = vi.fn().mockResolvedValueOnce('old').mockRejectedValue(failure);

    const first = await fetcher.fetch('k', MINUTE, load);
    clock.advance(5 * MINUTE);
    const fallback = await fetcher.fetch('k', MINUTE, load);
    expect(fallback).toEqual({ value: 'old', fetchedAt: first.fetchedAt, cached: true, stale: true });
  });

  it('rethrows the typed error when there is nothing stale to serve', async () => {
    const { fetcher } = setup();
    await expect(fetcher.fetch('a', MINUTE, () => Promise.reject(new UpstreamUnavailableError()))).rejects.toBeInstanceOf(
      UpstreamUnavailableError,
    );
    await expect(fetcher.fetch('b', MINUTE, () => Promise.reject(new RateLimitedError()))).rejects.toBeInstanceOf(
      RateLimitedError,
    );
  });

  it('recovers from stale to fresh when the upstream comes back', async () => {
    const { clock, fetcher } = setup({ failureBackoffMs: MINUTE });
    const load = vi
      .fn()
      .mockResolvedValueOnce('old')
      .mockRejectedValueOnce(new UpstreamUnavailableError())
      .mockResolvedValueOnce('new');

    await fetcher.fetch('k', MINUTE, load);
    clock.advance(2 * MINUTE);
    expect((await fetcher.fetch('k', MINUTE, load)).stale).toBe(true);
    clock.advance(2 * MINUTE);
    expect(await fetcher.fetch('k', MINUTE, load)).toMatchObject({ value: 'new', cached: false, stale: false });
  });

  it('leaves a failing upstream alone for a while instead of burning quota', async () => {
    const { clock, fetcher } = setup({ failureBackoffMs: MINUTE });
    const load = vi.fn().mockRejectedValue(new UpstreamUnavailableError());

    await expect(fetcher.fetch('k', MINUTE, load)).rejects.toBeInstanceOf(UpstreamUnavailableError);
    clock.advance(30 * SECOND);
    await expect(fetcher.fetch('k', MINUTE, load)).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(load).toHaveBeenCalledTimes(1);

    clock.advance(30 * SECOND);
    await expect(fetcher.fetch('k', MINUTE, load)).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('remembers "not found", so a wrong train number costs one upstream request', async () => {
    const { clock, fetcher } = setup();
    const load = vi.fn().mockRejectedValue(new NotFoundError('That train was not found.'));

    await expect(fetcher.fetch('k', DAY, load)).rejects.toThrow('That train was not found.');
    clock.advance(59 * MINUTE);
    await expect(fetcher.fetch('k', DAY, load)).rejects.toBeInstanceOf(NotFoundError);
    expect(load).toHaveBeenCalledTimes(1);

    // The memory is short (an hour at most): the train may exist tomorrow.
    clock.advance(MINUTE);
    await expect(fetcher.fetch('k', DAY, load)).rejects.toBeInstanceOf(NotFoundError);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not paper over other errors with stale data', async () => {
    const { clock, fetcher } = setup();
    const load = vi
      .fn()
      .mockResolvedValueOnce('old')
      .mockRejectedValueOnce(new BadRequestError('Nope.'))
      .mockRejectedValueOnce(new Error('bug'));

    await fetcher.fetch('k', MINUTE, load);
    clock.advance(2 * MINUTE);
    await expect(fetcher.fetch('k', MINUTE, load)).rejects.toBeInstanceOf(BadRequestError);
    await expect(fetcher.fetch('k', MINUTE, load)).rejects.toThrow('bug');
  });

  it('shares one upstream call between concurrent requests for the same key', async () => {
    const { fetcher } = setup();
    let release: (value: string) => void = () => {};
    const load = vi.fn(() => new Promise<string>((resolve) => (release = resolve)));

    const both = Promise.all([fetcher.fetch('k', MINUTE, load), fetcher.fetch('k', MINUTE, load)]);
    release('shared');
    const [a, b] = await both;
    expect(a.value).toBe('shared');
    expect(b.value).toBe('shared');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('caps every TTL at maxTtlMs', async () => {
    const { clock, fetcher } = setup({ maxTtlMs: 30 * SECOND });
    const load = vi.fn().mockResolvedValue('v');
    await fetcher.fetch('k', DAY, load);
    clock.advance(29 * SECOND);
    await fetcher.fetch('k', DAY, load);
    expect(load).toHaveBeenCalledTimes(1);
    clock.advance(SECOND);
    await fetcher.fetch('k', DAY, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('caches null as a real answer', async () => {
    const { fetcher } = setup();
    const load = vi.fn().mockResolvedValue(null);
    await fetcher.fetch('k', MINUTE, load);
    expect(await fetcher.fetch('k', MINUTE, load)).toMatchObject({ value: null, cached: true });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
