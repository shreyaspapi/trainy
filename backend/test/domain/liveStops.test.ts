import { describe, expect, it } from 'vitest';
import { resolveLiveStops, sameStationName } from '../../src/domain/liveStops.js';
import type { Timetable, TimetableStop } from '../../src/domain/model.js';
import { mapLiveStatus, mapTimetable } from '../../src/providers/irctcdev/mappers.js';
import { LiveBody, ScheduleBody } from '../../src/providers/irctcdev/schemas.js';
import { irctcFixture } from '../helpers.js';

describe('sameStationName', () => {
  it.each([
    ['KSR BENGALURU', 'Ksr Bengaluru'],
    ['VADODARA JN', 'Vadodara Junction'],
    ['AGRA CANTT', 'Agra Cantt.'],
    ['HAZRAT NIZAMUDDIN', 'H Nizamuddin'],
    ['VIRANGANA LAKSHMIBAI JHANSI JN', 'V Lakshmibai Jhansi Jhs'],
    ['SRI SATHYA SAI PRASANTHI NILAYAM', 'Sai P Nilayam'],
    ['MANTRALAYAM ROAD', 'Mantralayam Rd'],
  ])('%s = %s', (a, b) => {
    expect(sameStationName(a, b)).toBe(true);
  });

  it.each([
    ['NEW DELHI', 'Old Delhi'],
    ['BHOPAL JN', 'Bhusaval Jn'],
    ['KOTA JN', 'Kotdwar'],
    ['', 'Kota'],
  ])('%s ≠ %s', (a, b) => {
    expect(sameStationName(a, b)).toBe(false);
  });
});

describe('resolveLiveStops', () => {
  it('matches every stop of the real 12951 live status to the real 12951 schedule', () => {
    const timetable = mapTimetable(ScheduleBody.parse(irctcFixture('schedule-12951')));
    const live = mapLiveStatus(LiveBody.parse(irctcFixture('live-12951-not-started')).data, '2026-12-10')!;
    const resolved = resolveLiveStops(timetable, live);
    expect(resolved.stops.map((stop) => stop.code)).toEqual(['MMCT', 'BVI', 'ST', 'BRC', 'RTM', 'NAD', 'KOTA', 'NDLS']);
  });

  it('drops places where the train does not stop and keeps running order (real 12627 under way)', () => {
    const halts: Array<[string, string, number | null]> = [
      ['SBC', 'KSR BENGALURU', 0],
      ['BNC', 'BANGALORE CANT', 6],
      ['DMM', 'DHARMAVARAM JN', 201],
      ['GTL', 'GUNTAKAL JN', 302],
      ['DD', 'DAUND JN', 869],
      ['ANG', 'AHILYANAGAR', 954],
      ['BAP', 'BELAPUR', 1021],
      ['VGLJ', 'VIRANGANA LAKSHMIBAI JHANSI JN', 1960],
      ['NZM', 'HAZRAT NIZAMUDDIN', 2377],
      ['NDLS', 'NEW DELHI', 2384],
    ];
    const stops = halts.map(
      ([code, name, distanceKm], index): TimetableStop => ({
        code,
        name,
        lat: null,
        lon: null,
        distanceKm,
        arrivalOffsetMinutes: index === 0 ? null : 1000 + index * 60,
        departureOffsetMinutes: index === halts.length - 1 ? null : 1005 + index * 60,
        platform: null,
      }),
    );
    const timetable: Timetable = {
      number: '12627',
      name: 'KARNATAKA EXP',
      from: { code: 'SBC', name: 'KSR Bengaluru' },
      to: { code: 'NDLS', name: 'New Delhi' },
      distanceKm: 2384,
      durationMinutes: null,
      stops,
      formation: [],
    };
    const live = mapLiveStatus(LiveBody.parse(irctcFixture('live-12627-running')).data, '2026-12-09')!;
    const resolved = resolveLiveStops(timetable, live);
    const codes = resolved.stops.map((stop) => stop.code);
    // "Bengaluru Cant" has neither a matching name nor a distance; "Vambori" is not a halt.
    expect(codes).toEqual(['SBC', 'DMM', 'GTL', 'DD', 'ANG', 'BAP', 'VGLJ', 'NZM', 'NDLS']);
    expect(resolved.stops.find((stop) => stop.code === 'ANG')).toMatchObject({ state: 'departed', delayMinutes: 31 });
    expect(resolved.stops.find((stop) => stop.code === 'BAP')).toMatchObject({ state: 'upcoming' });
  });

  it('leaves a snapshot whose stops already carry codes untouched', () => {
    const timetable = mapTimetable(ScheduleBody.parse(irctcFixture('schedule-12951')));
    const live = mapLiveStatus(LiveBody.parse(irctcFixture('live-12951-not-started')).data, '2026-12-10')!;
    const coded = { ...live, stops: live.stops.map((stop, index) => ({ ...stop, code: timetable.stops[index]!.code })) };
    expect(resolveLiveStops(timetable, coded)).toBe(coded);
  });
});
