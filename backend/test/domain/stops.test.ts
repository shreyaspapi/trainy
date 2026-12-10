import { describe, expect, it } from 'vitest';
import {
  applyDelay,
  delayMinutesBetween,
  nextStopIndexFromLive,
  nextStopIndexFromTimes,
  stopStatuses,
} from '../../src/domain/stops.js';
import { MINUTE } from '../helpers.js';

const at = (minutes: number): number => minutes * MINUTE;

describe('delay maths', () => {
  it('measures delay in whole minutes, negative when early', () => {
    expect(delayMinutesBetween(at(100), at(112))).toBe(12);
    expect(delayMinutesBetween(at(100), at(100))).toBe(0);
    expect(delayMinutesBetween(at(100), at(97))).toBe(-3);
    expect(delayMinutesBetween(0, 7 * MINUTE + 54_000)).toBe(8);
  });

  it('pushes a scheduled time back by the delay and keeps null as null', () => {
    expect(applyDelay(at(100), 25)).toBe(at(125));
    expect(applyDelay(at(100), -5)).toBe(at(95));
    expect(applyDelay(null, 25)).toBeNull();
  });
});

describe('nextStopIndexFromTimes', () => {
  const stops = [
    { arrivalMs: null, departureMs: at(10) },
    { arrivalMs: at(20), departureMs: at(22) },
    { arrivalMs: at(30), departureMs: at(31) },
    { arrivalMs: at(40), departureMs: null },
  ];

  it('is the origin before departure', () => {
    expect(nextStopIndexFromTimes(stops, at(5))).toBe(0);
  });

  it('moves on at the moment of departure', () => {
    expect(nextStopIndexFromTimes(stops, at(10))).toBe(1);
  });

  it('keeps a stop as next while the train stands there', () => {
    expect(nextStopIndexFromTimes(stops, at(21))).toBe(1);
    expect(nextStopIndexFromTimes(stops, at(22))).toBe(2);
  });

  it('is null once the last stop has been reached', () => {
    expect(nextStopIndexFromTimes(stops, at(39))).toBe(3);
    expect(nextStopIndexFromTimes(stops, at(40))).toBeNull();
    expect(nextStopIndexFromTimes(stops, at(500))).toBeNull();
  });

  it('steps over stops without times when a later stop has been passed', () => {
    const gappy = [
      { arrivalMs: null, departureMs: at(10) },
      { arrivalMs: null, departureMs: null },
      { arrivalMs: at(30), departureMs: at(31) },
      { arrivalMs: at(40), departureMs: null },
    ];
    expect(nextStopIndexFromTimes(gappy, at(15))).toBe(1);
    expect(nextStopIndexFromTimes(gappy, at(35))).toBe(3);
  });

  it('handles an empty list', () => {
    expect(nextStopIndexFromTimes([], at(5))).toBeNull();
  });
});

describe('nextStopIndexFromLive', () => {
  const unknown = [null, null, null, null];

  it('has no next stop once arrived', () => {
    expect(nextStopIndexFromLive(4, { status: 'arrived', stopStates: unknown, hintedNextIndex: 2 }, 1)).toBeNull();
  });

  it.each(['not_started', 'cancelled'] as const)('points at the origin when %s', (status) => {
    expect(nextStopIndexFromLive(4, { status, stopStates: unknown, hintedNextIndex: null }, 3)).toBe(0);
  });

  it('prefers per-stop live states: the stop after the last departed one', () => {
    const stopStates = ['departed', 'departed', 'at_station', 'upcoming'] as const;
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates, hintedNextIndex: 3 }, 0)).toBe(2);
  });

  it('copes with partial per-stop states', () => {
    const stopStates = ['departed', null, null, null] as const;
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates, hintedNextIndex: null }, null)).toBe(1);
  });

  it('never picks a stop the train will skip', () => {
    const stopStates = ['departed', 'skipped', 'skipped', 'upcoming'] as const;
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates, hintedNextIndex: null }, null)).toBe(3);
  });

  it('uses the provider hint when there are no per-stop states', () => {
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates: unknown, hintedNextIndex: 2 }, 1)).toBe(2);
  });

  it('falls back to the clock, and to the last stop when the clock says arrived but the train is running', () => {
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates: unknown, hintedNextIndex: null }, 1)).toBe(1);
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates: unknown, hintedNextIndex: null }, null)).toBe(3);
  });

  it('keeps the last stop as next while a running train has departed everything before it', () => {
    const stopStates = ['departed', 'departed', 'departed', 'departed'] as const;
    expect(nextStopIndexFromLive(4, { status: 'running', stopStates, hintedNextIndex: null }, null)).toBe(3);
  });
});

describe('stopStatuses', () => {
  it('marks stops before, at and after the next stop', () => {
    expect(stopStatuses(4, 2)).toEqual(['departed', 'departed', 'next', 'upcoming']);
    expect(stopStatuses(3, 0)).toEqual(['next', 'upcoming', 'upcoming']);
  });

  it('marks every stop departed once arrived', () => {
    expect(stopStatuses(3, null)).toEqual(['departed', 'departed', 'departed']);
  });

  it('always yields exactly one next stop unless arrived', () => {
    for (let count = 1; count <= 8; count += 1) {
      for (let next = 0; next < count; next += 1) {
        expect(stopStatuses(count, next).filter((status) => status === 'next')).toHaveLength(1);
      }
      expect(stopStatuses(count, null)).not.toContain('next');
    }
  });
});
