import { describe, expect, it } from 'vitest';
import { boardRowStatus, toBoardRows } from '../../src/domain/board.js';
import { isLonLat, thinRoute } from '../../src/domain/geo.js';
import type { LonLat } from '../../src/domain/contract.js';
import type { BoardEntry } from '../../src/domain/model.js';

const entry = (overrides: Partial<BoardEntry>): BoardEntry => ({
  trainNumber: '12302',
  trainName: 'Howrah Rajdhani',
  origin: { code: 'NDLS', name: 'New Delhi' },
  destination: { code: 'HWH', name: 'Howrah Jn' },
  platform: '9',
  state: 'upcoming',
  scheduledArrival: null,
  scheduledDeparture: '2026-12-10T16:50:00+05:30',
  expectedArrival: null,
  expectedDeparture: '2026-12-10T16:50:00+05:30',
  delayMinutes: 0,
  ...overrides,
});

describe('boardRowStatus', () => {
  it.each([
    ['upcoming', 0, 'departures', 'on_time'],
    ['upcoming', null, 'departures', 'on_time'],
    ['upcoming', -2, 'departures', 'on_time'],
    ['upcoming', 12, 'departures', 'late'],
    ['at_station', 12, 'departures', 'boarding'],
    ['departed', 12, 'departures', 'departed'],
    ['cancelled', null, 'departures', 'cancelled'],
    ['upcoming', 0, 'arrivals', 'on_time'],
    ['upcoming', 40, 'arrivals', 'late'],
    ['at_station', 0, 'arrivals', 'arrived'],
    ['departed', 5, 'arrivals', 'arrived'],
    ['cancelled', null, 'arrivals', 'cancelled'],
  ] as const)('%s with delay %s on %s is %s', (state, delayMinutes, type, expected) => {
    expect(boardRowStatus({ state, delayMinutes }, type)).toBe(expected);
  });
});

describe('toBoardRows', () => {
  const through = entry({
    trainNumber: '12951',
    scheduledArrival: '2026-12-10T16:00:00+05:30',
    scheduledDeparture: '2026-12-10T16:10:00+05:30',
    expectedArrival: '2026-12-10T16:20:00+05:30',
    expectedDeparture: '2026-12-10T16:30:00+05:30',
    delayMinutes: 20,
  });
  const starting = entry({ trainNumber: '12302' });
  const ending = entry({
    trainNumber: '12301',
    scheduledArrival: '2026-12-10T15:00:00+05:30',
    scheduledDeparture: null,
    expectedArrival: '2026-12-10T15:00:00+05:30',
    expectedDeparture: null,
    state: 'at_station',
  });

  it('lists departures earliest first and leaves out trains that end here', () => {
    const rows = toBoardRows([starting, ending, through], 'departures');
    expect(rows.map((row) => row.trainNumber)).toEqual(['12951', '12302']);
    expect(rows[0]).toMatchObject({
      scheduledTime: '2026-12-10T16:10:00+05:30',
      expectedTime: '2026-12-10T16:30:00+05:30',
      delayMinutes: 20,
      status: 'late',
    });
  });

  it('lists arrivals and leaves out trains that start here', () => {
    const rows = toBoardRows([starting, ending, through], 'arrivals');
    expect(rows.map((row) => row.trainNumber)).toEqual(['12301', '12951']);
    expect(rows[0]?.status).toBe('arrived');
    expect(rows[1]?.scheduledTime).toBe('2026-12-10T16:00:00+05:30');
  });

  it('blanks expected time and delay for cancelled trains', () => {
    const [row] = toBoardRows([entry({ state: 'cancelled', delayMinutes: 15 })], 'departures');
    expect(row).toMatchObject({ status: 'cancelled', expectedTime: null, delayMinutes: null });
  });
});

describe('geo helpers', () => {
  it('recognises valid [lon, lat] pairs', () => {
    expect(isLonLat([72.82, 18.97])).toBe(true);
    expect(isLonLat([72.82, 18.97, 12])).toBe(true);
    expect(isLonLat([72.82])).toBe(false);
    expect(isLonLat([200, 18.97])).toBe(false);
    expect(isLonLat([72.82, 95])).toBe(false);
    expect(isLonLat(['72.82', 18.97])).toBe(false);
    expect(isLonLat([Number.NaN, 18.97])).toBe(false);
    expect(isLonLat(null)).toBe(false);
  });

  it('thins a long polyline but keeps both ends', () => {
    const points = Array.from({ length: 1001 }, (_, i): LonLat => [70 + i / 1000, 20]);
    const thinned = thinRoute(points, 100);
    expect(thinned).toHaveLength(100);
    expect(thinned[0]).toEqual(points[0]);
    expect(thinned[99]).toEqual(points[1000]);
  });

  it('leaves a short polyline untouched', () => {
    const points: LonLat[] = [
      [72.82, 18.97],
      [77.22, 28.64],
    ];
    expect(thinRoute(points, 500)).toEqual(points);
  });
});
