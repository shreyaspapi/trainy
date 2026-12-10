import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOfOffset,
  floorToMinute,
  isValidDate,
  istDateOf,
  istMidnightMs,
  istMinuteOfDay,
  istMonthKey,
  normaliseToIstIso,
  offsetToMs,
  parseClockTime,
  parseIsoToMs,
  toIstIso,
} from '../../src/domain/time.js';

describe('toIstIso', () => {
  it('formats an instant with the +05:30 offset', () => {
    expect(toIstIso(Date.parse('2026-12-09T11:30:00Z'))).toBe('2026-12-09T17:00:00+05:30');
  });

  it('rolls the date forward when IST is already past midnight', () => {
    expect(toIstIso(Date.parse('2026-12-09T20:15:30Z'))).toBe('2026-12-10T01:45:30+05:30');
  });

  it('drops milliseconds', () => {
    expect(toIstIso(Date.parse('2026-12-09T11:30:00.999Z'))).toBe('2026-12-09T17:00:00+05:30');
  });
});

describe('IST calendar dates', () => {
  it('changes date at IST midnight, not UTC midnight', () => {
    expect(istDateOf(Date.parse('2026-12-09T18:29:59Z'))).toBe('2026-12-09');
    expect(istDateOf(Date.parse('2026-12-09T18:30:00Z'))).toBe('2026-12-10');
    // 02:00 IST is still the previous day in UTC.
    expect(istDateOf(Date.parse('2026-12-10T02:00:00+05:30'))).toBe('2026-12-10');
  });

  it('finds IST midnight of a date', () => {
    expect(istMidnightMs('2026-12-10')).toBe(Date.parse('2026-12-09T18:30:00Z'));
    expect(toIstIso(istMidnightMs('2026-12-10'))).toBe('2026-12-10T00:00:00+05:30');
  });

  it('rejects impossible dates', () => {
    expect(() => istMidnightMs('2026-02-30')).toThrow(RangeError);
    expect(() => istMidnightMs('tomorrow')).toThrow(RangeError);
  });

  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-09', 0)).toBe('2026-12-09');
  });

  it('gives the IST month, which can be ahead of the UTC month', () => {
    expect(istMonthKey(Date.parse('2026-12-31T18:29:59Z'))).toBe('2026-12');
    expect(istMonthKey(Date.parse('2026-12-31T18:30:00Z'))).toBe('2027-01');
  });

  it('gives minutes since IST midnight', () => {
    expect(istMinuteOfDay(Date.parse('2026-12-09T17:00:00+05:30'))).toBe(1020);
    expect(istMinuteOfDay(Date.parse('2026-12-09T18:30:00Z'))).toBe(0);
  });
});

describe('isValidDate', () => {
  it.each(['2026-12-09', '2028-02-29', '2026-01-01'])('accepts %s', (date) => {
    expect(isValidDate(date)).toBe(true);
  });

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-2-3', '09-12-2026', '2026-12-09T00:00:00', ''])(
    'rejects %s',
    (date) => {
      expect(isValidDate(date)).toBe(false);
    },
  );
});

describe('parseClockTime', () => {
  it('parses HH:MM into minutes since midnight', () => {
    expect(parseClockTime('17:00')).toBe(1020);
    expect(parseClockTime('00:00')).toBe(0);
    expect(parseClockTime('7:05')).toBe(425);
    expect(parseClockTime('23:59:30')).toBe(1439);
  });

  it.each([null, undefined, '', 'soon', '24:00', '12:60', '1700'])('returns null for %s', (value) => {
    expect(parseClockTime(value)).toBeNull();
  });
});

describe('timetable offsets', () => {
  it('turns an offset into an instant on the right day', () => {
    // Day 1 17:00 and day 2 08:32 of a journey starting 9 December.
    expect(toIstIso(offsetToMs('2026-12-09', 1020))).toBe('2026-12-09T17:00:00+05:30');
    expect(toIstIso(offsetToMs('2026-12-09', 1440 + 512))).toBe('2026-12-10T08:32:00+05:30');
  });

  it('carries a day offset across a month end', () => {
    expect(toIstIso(offsetToMs('2026-12-31', 2 * 1440 + 5))).toBe('2027-01-02T00:05:00+05:30');
  });

  it('numbers journey days from 1', () => {
    expect(dayOfOffset(0)).toBe(1);
    expect(dayOfOffset(1439)).toBe(1);
    expect(dayOfOffset(1440)).toBe(2);
    expect(dayOfOffset(2 * 1440 + 5)).toBe(3);
  });
});

describe('ISO parsing', () => {
  it('parses timestamps in any offset', () => {
    expect(parseIsoToMs('2026-11-02T14:01:51+05:30')).toBe(Date.parse('2026-11-02T08:31:51Z'));
    expect(parseIsoToMs('not a date')).toBeNull();
    expect(parseIsoToMs(null)).toBeNull();
  });

  it('re-expresses UTC timestamps in IST', () => {
    expect(normaliseToIstIso('2026-11-02T08:32:00.925Z')).toBe('2026-11-02T14:02:00+05:30');
    expect(normaliseToIstIso(undefined)).toBeNull();
    expect(normaliseToIstIso('garbage')).toBeNull();
  });

  it('floors to the minute', () => {
    expect(toIstIso(floorToMinute(Date.parse('2026-12-09T17:00:59.999+05:30')))).toBe('2026-12-09T17:00:00+05:30');
  });
});
