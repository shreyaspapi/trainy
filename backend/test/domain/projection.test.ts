import { describe, expect, it } from 'vitest';
import type { LonLat } from '../../src/domain/contract.js';
import type { LiveSnapshot, LiveStopUpdate, Timetable } from '../../src/domain/model.js';
import { pointBetween, projectLive } from '../../src/domain/projection.js';
import { TestClock } from '../helpers.js';

/**
 * Leaves A at 10:00, B 11:00-11:05 (60 km), C 13:00-13:05 (180 km), arrives D at 14:00 (240 km).
 * Straight north along a meridian, one degree per 120 km or so.
 */
const timetable: Timetable = {
  number: '12345',
  name: 'Test Express',
  from: { code: 'A', name: 'Alpha' },
  to: { code: 'D', name: 'Delta' },
  distanceKm: 240,
  durationMinutes: 240,
  stops: [
    { code: 'A', name: 'Alpha', lat: 20, lon: 75, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 600, platform: null },
    { code: 'B', name: 'Bravo', lat: 20.5, lon: 75, distanceKm: 60, arrivalOffsetMinutes: 660, departureOffsetMinutes: 665, platform: null },
    { code: 'C', name: 'Charlie', lat: 21.5, lon: 75, distanceKm: 180, arrivalOffsetMinutes: 780, departureOffsetMinutes: 785, platform: null },
    { code: 'D', name: 'Delta', lat: 22, lon: 75, distanceKm: 240, arrivalOffsetMinutes: 840, departureOffsetMinutes: null, platform: null },
  ],
  formation: [],
};

const DATE = '2026-12-10';
const at = (time: string): number => Date.parse(`${DATE}T${time}:00+05:30`);

const update = (code: string, state: LiveStopUpdate['state'], delayMinutes: number | null = null): LiveStopUpdate => ({
  code,
  state,
  expectedArrival: null,
  expectedDeparture: null,
  delayMinutes,
  platform: null,
});

const reading = (overrides: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  startDate: DATE,
  status: 'running',
  lat: 20.25,
  lon: 75,
  speedKmh: 80,
  delayMinutes: 10,
  lastStationCode: 'A',
  nextStationCode: 'B',
  description: 'Between Alpha and Bravo',
  updatedAt: `${DATE}T10:40:00+05:30`,
  stops: [update('A', 'departed', 10), update('B', 'upcoming'), update('C', 'upcoming'), update('D', 'upcoming')],
  ...overrides,
});

/** Projects `live`, read at `readAt`, to the test clock's time. */
const project = (clock: TestClock, live: LiveSnapshot = reading(), readAt = at('10:40'), geometry: LonLat[] = []) =>
  projectLive({ timetable, date: DATE, live, readingAtMs: readAt, nowMs: clock.now(), geometry });

const states = (live: LiveSnapshot) => live.stops.map((stop) => stop.state);

describe('projectLive', () => {
  it('shows a fresh reading with a reported position as it is', () => {
    const clock = new TestClock(`${DATE}T10:41:00+05:30`);
    const live = project(clock);
    expect(live).toMatchObject({ status: 'running', lat: 20.25, lon: 75, speedKmh: 80, estimated: false, description: 'Between Alpha and Bravo' });
    expect(states(live)).toEqual(['departed', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('holds the last known delay constant for every stop ahead', () => {
    const live = project(new TestClock(`${DATE}T10:41:00+05:30`));
    expect(live.stops.map((stop) => [stop.expectedArrival, stop.expectedDeparture, stop.delayMinutes])).toEqual([
      [null, `${DATE}T10:10:00+05:30`, 10],
      [`${DATE}T11:10:00+05:30`, `${DATE}T11:15:00+05:30`, 10],
      [`${DATE}T13:10:00+05:30`, `${DATE}T13:15:00+05:30`, 10],
      [`${DATE}T14:10:00+05:30`, null, 10],
    ]);
  });

  it('moves the train on as the clock passes the expected times', () => {
    const clock = new TestClock(`${DATE}T11:12:00+05:30`);
    // At Bravo (11:10-11:15 with the delay).
    let live = project(clock);
    expect(states(live)).toEqual(['departed', 'at_station', 'upcoming', 'upcoming']);
    expect(live).toMatchObject({ lat: 20.5, lon: 75, speedKmh: 0, estimated: true });

    // Bravo departed at 11:15; Charlie due 13:10: a quarter of the way at 11:43:45.
    clock.set(`${DATE}T11:43:45+05:30`);
    live = project(clock);
    expect(states(live)).toEqual(['departed', 'departed', 'upcoming', 'upcoming']);
    expect(live.lat).toBeCloseTo(20.75, 5);
    expect(live.speedKmh).toBe(63); // 120 km in 115 min
    expect(live).toMatchObject({ estimated: true, lastStationCode: null, nextStationCode: null, description: null });
  });

  it('turns a running train into an arrived one once the last expected arrival has passed', () => {
    const live = project(new TestClock(`${DATE}T14:11:00+05:30`));
    expect(live.status).toBe('arrived');
    expect(states(live)).toEqual(['departed', 'departed', 'departed', 'departed']);
  });

  it('interpolates from the reported position while the train is on the same leg', () => {
    // Read at 10:40 at 20.25; due at Bravo (20.5) at 11:10: half way there at 10:55.
    const live = project(new TestClock(`${DATE}T10:55:00+05:30`));
    expect(states(live)).toEqual(['departed', 'upcoming', 'upcoming', 'upcoming']);
    expect(live.lat).toBeCloseTo(20.375, 5);
    expect(live.estimated).toBe(true);
  });

  it('does not pass a stop the reading had not reached, even when its expected time was already behind the reading', () => {
    // Read at 11:30 with only Alpha departed: Bravo (expected 11:15) was not reached by then.
    const late = reading({ updatedAt: `${DATE}T11:30:00+05:30` });
    const live = project(new TestClock(`${DATE}T11:40:00+05:30`), late, at('11:30'));
    expect(states(live)).toEqual(['departed', 'upcoming', 'upcoming', 'upcoming']);
    // Held at the point nearest Bravo, at no particular speed.
    expect(live).toMatchObject({ lat: 20.5, speedKmh: null, estimated: true });
  });

  it('does not move the train past a stop ahead that is marked skipped', () => {
    // Charlie is cancelled further down the line; the train is still between Alpha and Bravo.
    const diverted = reading({ stops: [update('A', 'departed', 10), update('B', 'upcoming'), update('C', 'skipped'), update('D', 'upcoming')] });
    const live = project(new TestClock(`${DATE}T10:55:00+05:30`), diverted);
    expect(states(live)).toEqual(['departed', 'upcoming', 'skipped', 'upcoming']);
    expect(live.lat).toBeCloseTo(20.375, 5);

    // Past Bravo, the next stop is Delta: the leg runs from Bravo, over the skipped Charlie.
    const later = project(new TestClock(`${DATE}T12:00:00+05:30`), diverted);
    expect(states(later)).toEqual(['departed', 'departed', 'skipped', 'upcoming']);
    expect(later.lat!).toBeGreaterThan(20.5);
    expect(later.lat!).toBeLessThan(22);
  });

  it('ends a run at its last served stop when the timetable end is skipped', () => {
    const shortened = reading({ stops: [update('A', 'departed', 10), update('B', 'upcoming'), update('C', 'upcoming'), update('D', 'skipped')] });
    const live = project(new TestClock(`${DATE}T13:20:00+05:30`), shortened);
    expect(live.status).toBe('arrived');
    expect(states(live)).toEqual(['departed', 'departed', 'departed', 'skipped']);
  });

  it('follows the provider hints when there are no per-stop states', () => {
    const hinted = reading({ stops: [], lat: null, lon: null, nextStationCode: 'C', lastStationCode: 'B' });
    const live = project(new TestClock(`${DATE}T12:00:00+05:30`), hinted);
    expect(states(live)).toEqual(['departed', 'departed', 'upcoming', 'upcoming']);
    expect(live.estimated).toBe(true);
  });

  it('starts a not-started run once its expected departure has passed', () => {
    const waiting = reading({ status: 'not_started', delayMinutes: 0, stops: [], lat: 20, lon: 75, updatedAt: `${DATE}T09:50:00+05:30` });
    const clock = new TestClock(`${DATE}T09:55:00+05:30`);
    expect(project(clock, waiting, at('09:50'))).toEqual({ ...waiting, estimated: false });

    clock.set(`${DATE}T10:30:00+05:30`);
    const live = project(clock, waiting, at('09:50'));
    expect(live.status).toBe('running');
    expect(states(live)).toEqual(['departed', 'upcoming', 'upcoming', 'upcoming']);
    expect(live.lat).toBeCloseTo(20.25, 5);
    expect(live.estimated).toBe(true);
  });

  it('leaves arrived and cancelled readings alone', () => {
    const clock = new TestClock(`${DATE}T18:00:00+05:30`);
    for (const status of ['arrived', 'cancelled'] as const) {
      const done = reading({ status });
      expect(project(clock, done)).toEqual({ ...done, estimated: false });
    }
  });

  it('follows the track when there is geometry', () => {
    // A detour east between Bravo and Charlie.
    const geometry: LonLat[] = [
      [75, 20],
      [75, 20.5],
      [76, 21],
      [75, 21.5],
      [75, 22],
    ];
    const clock = new TestClock(`${DATE}T12:12:30+05:30`); // half way from 11:15 to 13:10
    const live = project(clock, reading(), at('10:40'), geometry);
    // Near the eastern vertex (the two legs differ slightly in length once longitude is scaled).
    expect(live.lon).toBeCloseTo(76, 2);
    expect(live.lat).toBeCloseTo(21, 2);
  });
});

describe('pointBetween', () => {
  it('falls back to a straight line without usable geometry', () => {
    expect(pointBetween([], [75, 20], [76, 21], 0.5)).toEqual([75.5, 20.5]);
    expect(pointBetween([[75, 20], [75, 20]], [75, 20], [76, 21], 0)).toEqual([75, 20]);
  });

  it('never runs backwards along the track', () => {
    const route: LonLat[] = [
      [75, 20],
      [75, 21],
      [75, 22],
    ];
    expect(pointBetween(route, [75, 22], [75, 20], 0.5)).toEqual([75, 21]);
    expect(pointBetween(route, [75, 20], [75, 22], 1)).toEqual([75, 22]);
  });
});
