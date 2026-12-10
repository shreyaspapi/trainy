import { describe, expect, it } from 'vitest';
import type { PnrStatus } from '../../src/domain/contract.js';
import type { LiveSnapshot, Timetable } from '../../src/domain/model.js';
import {
  DEFAULT_LIVE_REFRESH,
  FINISHED_RUN_TTL_MS,
  PNR_FINISHED_TTL_MS,
  PNR_OPEN_TTL_MS,
  currentRunDate,
  liveReadingDue,
  liveReadingTtl,
  pnrStatusSignature,
  pnrTtl,
  runIsOver,
  runsOn,
  startDateAt,
} from '../../src/domain/refresh.js';
import { DAY, HOUR, MINUTE, TestClock } from '../helpers.js';

/** Leaves A at 22:00, B 23:00-23:05, C 03:00-03:05 next day, arrives D 04:00. */
const timetable: Timetable = {
  number: '12345',
  name: 'Test Express',
  from: { code: 'A', name: 'Alpha' },
  to: { code: 'D', name: 'Delta' },
  distanceKm: 360,
  durationMinutes: 360,
  stops: [
    { code: 'A', name: 'Alpha', lat: 20, lon: 75, distanceKm: 0, arrivalOffsetMinutes: null, departureOffsetMinutes: 1320, platform: null },
    { code: 'B', name: 'Bravo', lat: 20.5, lon: 75, distanceKm: 60, arrivalOffsetMinutes: 1380, departureOffsetMinutes: 1385, platform: null },
    { code: 'C', name: 'Charlie', lat: 21.5, lon: 75, distanceKm: 300, arrivalOffsetMinutes: 1620, departureOffsetMinutes: 1625, platform: null },
    { code: 'D', name: 'Delta', lat: 22, lon: 75, distanceKm: 360, arrivalOffsetMinutes: 1680, departureOffsetMinutes: null, platform: null },
  ],
  formation: [],
};

const reading = (overrides: Partial<LiveSnapshot> = {}): LiveSnapshot => ({
  startDate: '2026-12-10',
  status: 'running',
  lat: null,
  lon: null,
  speedKmh: null,
  delayMinutes: 0,
  lastStationCode: null,
  nextStationCode: null,
  description: null,
  updatedAt: null,
  stops: [],
  ...overrides,
});

const policy = DEFAULT_LIVE_REFRESH;

describe('live refresh defaults', () => {
  it('reads every 5 min, up to 15 min on long stretches over 45 min, from 30 min before departure', () => {
    expect(policy).toEqual({ baseMs: 5 * MINUTE, maxMs: 15 * MINUTE, longStretchMs: 45 * MINUTE, leadMs: 30 * MINUTE });
  });
});

describe('liveReadingDue', () => {
  it('opens 30 min before departure and closes 12 h after the scheduled arrival', () => {
    const clock = new TestClock('2026-12-10T21:29:00+05:30');
    expect(liveReadingDue(timetable, '2026-12-10', clock.now(), policy)).toBe(false);
    clock.advance(MINUTE);
    expect(liveReadingDue(timetable, '2026-12-10', clock.now(), policy)).toBe(true);
    clock.set('2026-12-11T16:00:00+05:30');
    expect(liveReadingDue(timetable, '2026-12-10', clock.now(), policy)).toBe(true);
    clock.advance(MINUTE);
    expect(liveReadingDue(timetable, '2026-12-10', clock.now(), policy)).toBe(false);
  });

  it('follows the configured lead', () => {
    const now = Date.parse('2026-12-10T20:30:00+05:30');
    expect(liveReadingDue(timetable, '2026-12-10', now, { ...policy, leadMs: 90 * MINUTE })).toBe(true);
  });
});

describe('liveReadingTtl', () => {
  it('waits 5 min while the next stop is near, 15 min while it is more than 45 min away', () => {
    // 23:10: Bravo departed, Charlie due at 03:00.
    const between = reading({ stops: [{ code: 'B', state: 'departed', expectedArrival: null, expectedDeparture: null, delayMinutes: 0, platform: null }] });
    const clock = new TestClock('2026-12-10T23:10:00+05:30');
    expect(liveReadingTtl(timetable, '2026-12-10', between, clock.now(), policy)).toBe(15 * MINUTE);
    clock.set('2026-12-11T02:30:00+05:30');
    expect(liveReadingTtl(timetable, '2026-12-10', between, clock.now(), policy)).toBe(5 * MINUTE);
  });

  it('waits the base interval before the start, without a reading, and while standing at a station', () => {
    const now = Date.parse('2026-12-10T23:02:00+05:30');
    expect(liveReadingTtl(timetable, '2026-12-10', reading({ status: 'not_started' }), now, policy)).toBe(5 * MINUTE);
    expect(liveReadingTtl(timetable, '2026-12-10', null, now, policy)).toBe(5 * MINUTE);
    const atBravo = reading({ stops: [{ code: 'B', state: 'at_station', expectedArrival: null, expectedDeparture: null, delayMinutes: 0, platform: null }] });
    expect(liveReadingTtl(timetable, '2026-12-10', atBravo, now, policy)).toBe(5 * MINUTE);
  });

  it('stops asking once the run has arrived or is cancelled', () => {
    const now = Date.parse('2026-12-11T04:10:00+05:30');
    expect(liveReadingTtl(timetable, '2026-12-10', reading({ status: 'arrived' }), now, policy)).toBe(FINISHED_RUN_TTL_MS);
    expect(liveReadingTtl(timetable, '2026-12-10', reading({ status: 'cancelled' }), now, policy)).toBe(FINISHED_RUN_TTL_MS);
    expect(FINISHED_RUN_TTL_MS).toBeGreaterThan(12 * HOUR);
  });

  it('never goes below the base interval, whatever the maximum says', () => {
    const between = reading({ stops: [{ code: 'B', state: 'departed', expectedArrival: null, expectedDeparture: null, delayMinutes: 0, platform: null }] });
    const now = Date.parse('2026-12-10T23:10:00+05:30');
    expect(liveReadingTtl(timetable, '2026-12-10', between, now, { ...policy, maxMs: MINUTE })).toBe(5 * MINUTE);
  });
});

describe('currentRunDate', () => {
  const lead = policy.leadMs;
  it('is the run on the way, across midnight', () => {
    expect(currentRunDate(timetable, Date.parse('2026-12-11T02:00:00+05:30'), lead)).toBe('2026-12-10');
  });

  it('is the next run before it leaves, including within the lead', () => {
    expect(currentRunDate(timetable, Date.parse('2026-12-10T12:00:00+05:30'), lead)).toBe('2026-12-10');
    expect(currentRunDate(timetable, Date.parse('2026-12-10T21:40:00+05:30'), lead)).toBe('2026-12-10');
  });

  it('keeps an unread run for an hour past its arrival, a late one for its delay plus two hours', () => {
    const at = (iso: string) => Date.parse(iso);
    expect(currentRunDate(timetable, at('2026-12-11T05:00:00+05:30'), lead)).toBe('2026-12-10');
    expect(currentRunDate(timetable, at('2026-12-11T05:01:00+05:30'), lead)).toBe('2026-12-11');
    const late = () => reading({ delayMinutes: 120 });
    expect(currentRunDate(timetable, at('2026-12-11T07:59:00+05:30'), lead, late)).toBe('2026-12-10');
    expect(currentRunDate(timetable, at('2026-12-11T08:01:00+05:30'), lead, late)).toBe('2026-12-11');
  });

  it('moves on as soon as a reading says the run arrived', () => {
    const arrived = (date: string) => (date === '2026-12-10' ? reading({ status: 'arrived' }) : null);
    expect(currentRunDate(timetable, Date.parse('2026-12-11T03:50:00+05:30'), lead, arrived)).toBe('2026-12-11');
  });

  it('honours the running days', () => {
    // 2026-12-10 is a Thursday; this train runs on Saturdays only.
    const weekly = { ...timetable, runningDays: ['SAT'] };
    expect(runsOn(weekly, '2026-12-12')).toBe(true);
    expect(runsOn(weekly, '2026-12-10')).toBe(false);
    expect(runsOn(timetable, '2026-12-10')).toBe(true);
    expect(currentRunDate(weekly, Date.parse('2026-12-10T12:00:00+05:30'), lead)).toBe('2026-12-12');
  });
});

describe('startDateAt', () => {
  // Saturdays only: leaves A Sat 22:00, B Sat 23:00, C Sun 03:00, arrives D Sun 04:00.
  const weekly = { ...timetable, runningDays: ['SAT'] };

  it('takes a boarding date back to the start date by the day of the station', () => {
    // A booking boarding at C on Sunday 13 Dec is on the run that started Saturday 12 Dec.
    expect(startDateAt(weekly, 'C', '2026-12-13')).toBe('2026-12-12');
    expect(startDateAt(weekly, 'b', '2026-12-12')).toBe('2026-12-12');
    expect(startDateAt(weekly, 'A', '2026-12-12')).toBe('2026-12-12');
  });

  it('tries the arrival day for a stop either side of midnight', () => {
    const straddling: Timetable = {
      ...weekly,
      stops: weekly.stops.map((stop) => (stop.code === 'C' ? { ...stop, arrivalOffsetMinutes: 1435, departureOffsetMinutes: 1445 } : stop)),
    };
    // Departs C on day 2, arrives on day 1: a date given as the arrival day still finds Saturday's run.
    expect(startDateAt(straddling, 'C', '2026-12-13')).toBe('2026-12-12');
    expect(startDateAt(straddling, 'C', '2026-12-12')).toBe('2026-12-12');
  });

  it('answers the departure day when the train does not run then, and null off the route', () => {
    expect(startDateAt(weekly, 'C', '2026-12-15')).toBe('2026-12-14');
    expect(startDateAt(weekly, 'Z', '2026-12-13')).toBeNull();
  });
});

describe('runIsOver', () => {
  it('caps how long a late run is followed at 12 h past its arrival', () => {
    const now = Date.parse('2026-12-11T15:59:00+05:30');
    expect(runIsOver(timetable, '2026-12-10', reading({ delayMinutes: 2000 }), now)).toBe(false);
    expect(runIsOver(timetable, '2026-12-10', reading({ delayMinutes: 2000 }), now + 2 * MINUTE)).toBe(true);
  });
});

describe('PNR lifetimes', () => {
  const ticket = (chartPrepared: boolean): Pick<PnrStatus, 'date' | 'chartPrepared'> => ({ date: '2026-12-10', chartPrepared });

  it('keeps an open PNR for 30 min', () => {
    expect(pnrTtl(ticket(false), Date.parse('2026-12-09T10:00:00+05:30'))).toBe(30 * MINUTE);
    expect(PNR_OPEN_TTL_MS).toBe(30 * MINUTE);
  });

  it('keeps a charted PNR until the journey is over, and a finished one for good', () => {
    const now = Date.parse('2026-12-10T10:00:00+05:30');
    // The journey is taken as over three days after its date.
    expect(pnrTtl(ticket(true), now)).toBe(Date.parse('2026-12-13T00:00:00+05:30') - now);
    expect(pnrTtl(ticket(false), Date.parse('2026-12-13T00:00:00+05:30'))).toBe(PNR_FINISHED_TTL_MS);
    expect(PNR_FINISHED_TTL_MS).toBeGreaterThanOrEqual(30 * DAY);
  });

  it('signs the passenger statuses, so a new prediction is asked only when one changes', () => {
    const passengers = [
      { index: 1, bookingStatus: 'WL 3', currentStatus: 'WL 1', coach: null, berth: null, berthType: null, confirmed: false },
    ];
    const before = pnrStatusSignature({ passengers });
    expect(pnrStatusSignature({ passengers: [...passengers] })).toBe(before);
    expect(pnrStatusSignature({ passengers: [{ ...passengers[0]!, currentStatus: 'RAC 2' }] })).not.toBe(before);
  });
});
