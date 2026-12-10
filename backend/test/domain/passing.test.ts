import { describe, expect, it } from 'vitest';
import type { TimetableStop } from '../../src/domain/model.js';
import {
  interpolatePassMs,
  passingByStop,
  passingStatuses,
  positionOnLeg,
  reportedKm,
} from '../../src/domain/passing.js';

const at = (iso: string): number => Date.parse(iso);

describe('interpolatePassMs', () => {
  const from = { km: 392, ms: at('2026-12-09T21:06:00+05:30') };
  const to = { km: 653, ms: at('2026-12-10T00:25:00+05:30') };

  it('places a station by distance between the two stops, to the minute', () => {
    // 74 of 261 km into a 199-minute leg: 56.4 minutes after 21:06.
    expect(interpolatePassMs(from, to, 466)).toBe(at('2026-12-09T22:02:00+05:30'));
    expect(interpolatePassMs(from, to, 392)).toBe(from.ms);
    expect(interpolatePassMs(from, to, 653)).toBe(to.ms);
  });

  it('stays within the leg and gives nothing without times or distances', () => {
    expect(interpolatePassMs(from, to, 900)).toBe(to.ms);
    expect(interpolatePassMs({ ...from, ms: null }, to, 466)).toBeNull();
    expect(interpolatePassMs(from, { ...to, km: null }, 466)).toBeNull();
    // A leg that does not move forward cannot be interpolated.
    expect(interpolatePassMs(from, { ...to, km: 392 }, 466)).toBeNull();
    expect(interpolatePassMs(from, { ...to, ms: from.ms - 1 }, 466)).toBeNull();
  });
});

describe('passingStatuses', () => {
  const points = [{ distanceKm: 466 }, { distanceKm: 540 }, { distanceKm: 567 }];

  it('passes everything behind the train and nothing ahead of it', () => {
    expect(passingStatuses(points, 'behind', null)).toEqual(['passed', 'passed', 'passed']);
    expect(passingStatuses(points, 'ahead', 600)).toEqual(['upcoming', 'upcoming', 'upcoming']);
  });

  it('on the current leg, passes up to the position and makes the first one after it next', () => {
    expect(passingStatuses(points, 'current', 392)).toEqual(['next', 'upcoming', 'upcoming']);
    expect(passingStatuses(points, 'current', 476)).toEqual(['passed', 'next', 'upcoming']);
    expect(passingStatuses(points, 'current', 540)).toEqual(['passed', 'passed', 'next']);
    expect(passingStatuses(points, 'current', 653)).toEqual(['passed', 'passed', 'passed']);
    // Without a position the first one is next.
    expect(passingStatuses(points, 'current', null)).toEqual(['next', 'upcoming', 'upcoming']);
  });

  it('never passes a station after the next one, even out of order', () => {
    expect(passingStatuses([{ distanceKm: 500 }, { distanceKm: 450 }], 'current', 470)).toEqual(['next', 'upcoming']);
  });
});

describe('positionOnLeg', () => {
  const from = { km: 392, ms: at('2026-12-09T21:10:00+05:30') };
  const to = { km: 653, ms: at('2026-12-10T00:30:00+05:30') };
  const base = { from, to, atStopAhead: false, reported: null };

  it('moves by time between the departure and the arrival', () => {
    expect(positionOnLeg({ ...base, nowMs: from.ms })).toBe(392);
    expect(positionOnLeg({ ...base, nowMs: from.ms + 100 * 60_000 })).toBeCloseTo(392 + 261 / 2);
    expect(positionOnLeg({ ...base, nowMs: to.ms + 60_000 })).toBe(653);
    expect(positionOnLeg({ ...base, nowMs: from.ms - 60_000 })).toBe(392);
  });

  it('is at the stop ahead once the train stands there', () => {
    expect(positionOnLeg({ ...base, nowMs: from.ms, atStopAhead: true })).toBe(653);
  });

  it('starts from the reported place when it lies on the leg', () => {
    const reported = { km: 540, atMs: at('2026-12-09T22:00:00+05:30') };
    expect(positionOnLeg({ ...base, nowMs: reported.atMs, reported })).toBe(540);
    // Half way in time from the report to the arrival is half way in distance.
    const halfway = reported.atMs + (to.ms - reported.atMs) / 2;
    expect(positionOnLeg({ ...base, nowMs: halfway, reported })).toBeCloseTo(540 + (653 - 540) / 2);
    // A report from another leg is ignored.
    expect(positionOnLeg({ ...base, nowMs: from.ms, reported: { km: 100, atMs: from.ms } })).toBe(392);
  });

  it('holds at the reported place when the arrival is already overdue at the report', () => {
    const reported = { km: 600, atMs: to.ms + 10 * 60_000 };
    expect(positionOnLeg({ ...base, nowMs: to.ms + 20 * 60_000, reported })).toBe(600);
  });

  it('knows nothing without distances', () => {
    expect(positionOnLeg({ ...base, from: { ...from, km: null }, nowMs: from.ms })).toBeNull();
  });
});

const stop = (code: string, name: string, distanceKm: number | null, passing?: TimetableStop['passing']): TimetableStop => ({
  code,
  name,
  lat: null,
  lon: null,
  distanceKm,
  arrivalOffsetMinutes: null,
  departureOffsetMinutes: null,
  platform: null,
  ...(passing ? { passing } : {}),
});

describe('reportedKm', () => {
  const behind = stop('ANG', 'Ahilyanagar', 954, [
    { code: 'VBR', name: 'Vambori', lat: null, lon: null, distanceKm: 986 },
    { code: 'RRI', name: 'Rahuri', lat: null, lon: null, distanceKm: 998 },
  ]);
  const ahead = stop('BAP', 'Belapur', 1021);

  it('uses a reported distance, else finds the place on the leg by code, else by name', () => {
    expect(reportedKm({ code: null, name: 'Vambori', distanceKm: 990 }, behind, ahead)).toBe(990);
    expect(reportedKm({ code: 'RRI', name: null, distanceKm: null }, behind, ahead)).toBe(998);
    expect(reportedKm({ code: null, name: 'VAMBORI', distanceKm: null }, behind, ahead)).toBe(986);
    expect(reportedKm({ code: null, name: 'Belapur Rd', distanceKm: null }, behind, ahead)).toBe(1021);
  });

  it('gives nothing for a place that is not on the leg', () => {
    expect(reportedKm({ code: 'NDLS', name: 'New Delhi', distanceKm: null }, behind, ahead)).toBeNull();
    expect(reportedKm(null, behind, ahead)).toBeNull();
  });
});

describe('passingByStop', () => {
  const stops = [
    stop('BRC', 'Vadodara Jn', 392, [
      { code: 'GDA', name: 'Godhra Jn', lat: 22.78, lon: 73.61, distanceKm: 466 },
      { code: 'DHD', name: 'Dahod', lat: null, lon: null, distanceKm: 540 },
    ]),
    stop('RTM', 'Ratlam Jn', 653, [{ code: 'NAD', name: 'Nagda Jn', lat: null, lon: null, distanceKm: 694 }]),
    stop('KOTA', 'Kota Jn', 919),
  ];
  const scheduled = [
    { arrivalMs: null, departureMs: at('2026-12-09T21:06:00+05:30') },
    { arrivalMs: at('2026-12-10T00:25:00+05:30'), departureMs: at('2026-12-10T00:28:00+05:30') },
    { arrivalMs: at('2026-12-10T03:15:00+05:30'), departureMs: null },
  ];
  const input = {
    stops,
    scheduled,
    // Ten minutes late at Ratlam, the stop ahead.
    delays: [0, 10, 10],
    nextIndex: 1 as number | null,
    atNextStop: false,
    location: null,
    readingAtMs: null,
    nowMs: at('2026-12-09T22:20:00+05:30'),
  };

  it('times each station by distance, adds the delay at the stop ahead, and places the train among them', () => {
    const [afterVadodara, afterRatlam, afterKota] = passingByStop(input);
    expect(afterVadodara).toEqual([
      {
        code: 'GDA',
        name: 'Godhra Jn',
        lat: 22.78,
        lon: 73.61,
        distanceKm: 466,
        scheduledPass: '2026-12-09T22:02:00+05:30',
        expectedPass: '2026-12-09T22:12:00+05:30',
        status: 'passed',
      },
      {
        code: 'DHD',
        name: 'Dahod',
        lat: null,
        lon: null,
        distanceKm: 540,
        scheduledPass: '2026-12-09T22:59:00+05:30',
        expectedPass: '2026-12-09T23:09:00+05:30',
        status: 'next',
      },
    ]);
    expect(afterRatlam!.map((point) => point.status)).toEqual(['upcoming']);
    expect(afterKota).toEqual([]);
  });

  it('follows the reported place over the clock', () => {
    // At 22:20 the clock puts the train before Dahod; the reading says it passed it at 22:15.
    const reported = passingByStop({
      ...input,
      location: { code: null, name: 'Dahod', distanceKm: null },
      readingAtMs: at('2026-12-09T22:15:00+05:30'),
    });
    expect(reported[0]!.map((point) => point.status)).toEqual(['passed', 'passed']);
  });

  it('passes every station behind the train, and all of them once it has arrived', () => {
    const later = passingByStop({ ...input, nextIndex: 2, nowMs: at('2026-12-10T01:00:00+05:30') });
    expect(later[0]!.map((point) => point.status)).toEqual(['passed', 'passed']);
    expect(later[1]!.map((point) => point.status)).toEqual(['next']);
    const arrived = passingByStop({ ...input, nextIndex: null });
    expect(arrived.flat().every((point) => point.status === 'passed')).toBe(true);
  });

  it('passes the whole leg when the train stands at the next stop', () => {
    expect(passingByStop({ ...input, atNextStop: true })[0]!.map((point) => point.status)).toEqual(['passed', 'passed']);
  });

  it('keeps the stations but leaves their times out when the stops have no distances', () => {
    const noDistances = passingByStop({ ...input, stops: [{ ...stops[0]!, distanceKm: null }, stops[1]!, stops[2]!] });
    expect(noDistances[0]).toMatchObject([
      { code: 'GDA', scheduledPass: null, expectedPass: null, status: 'next' },
      { code: 'DHD', scheduledPass: null, expectedPass: null, status: 'upcoming' },
    ]);
  });
});
