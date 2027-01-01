import { describe, expect, it } from 'vitest';
import type { TrainStop } from '../../src/domain/contract.js';
import {
  approachingText,
  arrivalText,
  cancelledText,
  chartText,
  delayText,
  departedText,
  formatTemplate,
  friendApproachingText,
  friendArrivedText,
  friendCancelledText,
  friendDelayText,
  friendDepartedText,
  friendPlatformText,
  localized,
  nextStopText,
  platformText,
  startText,
  type JourneyView,
  type LocalizedText,
} from '../../src/push/journey.js';
import { PUSH_CATALOG } from './pushCatalog.js';

const ist = (time: string): number => Date.parse(`${time}+05:30`);

const stop = (code: string, name: string, delayMinutes: number, platform: string | null): TrainStop => ({
  code,
  name,
  lat: null,
  lon: null,
  distanceKm: null,
  day: 1,
  scheduledArrival: null,
  scheduledDeparture: null,
  expectedArrival: null,
  expectedDeparture: null,
  delayMinutes,
  platform,
  status: 'upcoming',
  passing: [],
});

const view = (fields: { status?: JourneyView['status']; delay?: number; fromDelay?: number; toDelay?: number; toPlatform?: string | null } = {}): JourneyView => ({
  status: fields.status ?? 'running',
  from: stop('MMCT', 'Mumbai Central', fields.fromDelay ?? 0, '5'),
  to: stop('NDLS', 'New Delhi', fields.toDelay ?? 0, fields.toPlatform === undefined ? '3' : fields.toPlatform),
  next: null,
  delayMinutes: fields.delay ?? 0,
  departureMs: ist('2026-12-09T17:00:00'),
  arrivalMs: ist('2026-12-10T08:32:00'),
  platform: null,
  progress: 0.5,
  hasLive: true,
});

const train = { number: '12951', name: 'Mumbai Rajdhani' };
const arrival = ist('2026-12-10T08:32:00');
// 25 min, 1 h and 1 h 10 min before the arrival.
const nows = [arrival - 25 * 60_000, arrival - 60 * 60_000, arrival - 70 * 60_000];

/** Every variant of every alert text, with the English it must read as. */
const cases: Array<[LocalizedText, string]> = [
  [platformText('5', 'Mumbai Central', false), 'Platform 5 at Mumbai Central'],
  [platformText('6', 'Mumbai Central', true), 'Platform changed to 6 at Mumbai Central'],
  [delayText(view({ status: 'upcoming' })), 'Now running on time. Departs Mumbai Central at 17:00.'],
  [delayText(view()), 'Now running on time. Arrives New Delhi at 08:32.'],
  [delayText(view({ status: 'upcoming', delay: 25 })), 'Running 25 min late. Departs Mumbai Central at 17:00.'],
  [delayText(view({ delay: 25 })), 'Running 25 min late. Arrives New Delhi at 08:32.'],
  [cancelledText('2026-12-09'), 'Cancelled for the journey on 9 Dec.'],
  [startText(view({ status: 'upcoming' })), 'Leaves Mumbai Central at 17:00. Follow it live on your Lock Screen.'],
  [startText(view()), 'On its way to New Delhi. Follow it live on your Lock Screen.'],
  [arrivalText(view({ toPlatform: null }), arrival - 12 * 60_000), 'Arriving at New Delhi in about 12 min.'],
  [arrivalText(view(), arrival - 12 * 60_000), 'Arriving at New Delhi in about 12 min. Platform 3.'],
  [chartText([]), 'Chart prepared.'],
  [chartText([{ coach: null, berth: null, currentStatus: 'WL 5' }]), 'Chart prepared. WL 5.'],
  [chartText([{ coach: 'B2', berth: null, currentStatus: 'CNF' }]), 'Chart prepared. B2.'],
  [chartText([{ coach: 'B2', berth: 34, currentStatus: 'CNF' }]), 'Chart prepared. Coach B2, berth 34.'],
  [
    chartText([
      { coach: 'B2', berth: 34, currentStatus: 'CNF' },
      { coach: null, berth: null, currentStatus: 'RAC 3' },
    ]),
    'Chart prepared. B2 34, RAC 3.',
  ],
  [approachingText(view(), nows[0]!), 'About 25 min to New Delhi. Due at 08:32.'],
  [approachingText(view(), nows[1]!), 'About 1 h to New Delhi. Due at 08:32.'],
  [approachingText(view(), nows[2]!), 'About 1 h 10 min to New Delhi. Due at 08:32.'],
  [departedText(view()), 'Left Mumbai Central at 17:00, on time. Arrives New Delhi at 08:32.'],
  [departedText(view({ fromDelay: 5 })), 'Left Mumbai Central at 17:00, 5 min late. Arrives New Delhi at 08:32.'],
  [nextStopText(view({ toPlatform: null }), nows[0]!), 'Next stop: New Delhi, about 25 min.'],
  [nextStopText(view(), nows[0]!), 'Next stop: New Delhi, about 25 min. Platform 3.'],
  [nextStopText(view({ toPlatform: null }), nows[1]!), 'Next stop: New Delhi, about 1 h.'],
  [nextStopText(view(), nows[1]!), 'Next stop: New Delhi, about 1 h. Platform 3.'],
  [nextStopText(view({ toPlatform: null }), nows[2]!), 'Next stop: New Delhi, about 1 h 10 min.'],
  [nextStopText(view(), nows[2]!), 'Next stop: New Delhi, about 1 h 10 min. Platform 3.'],
];

const friendCases: Array<[{ title: LocalizedText; body: LocalizedText }, string, string]> = [
  [friendArrivedText('Aarav', train, view()), "Aarav's train has arrived", '12951 Mumbai Rajdhani reached New Delhi at 08:32, on time.'],
  [friendArrivedText('Aarav', train, view({ toDelay: 9 })), "Aarav's train has arrived", '12951 Mumbai Rajdhani reached New Delhi at 08:32, 9 min late.'],
  [
    friendDepartedText('Aarav', train, view()),
    "Aarav's train has left",
    '12951 Mumbai Rajdhani left Mumbai Central at 17:00, on time. Due in New Delhi at 08:32.',
  ],
  [
    friendDepartedText('Aarav', train, view({ fromDelay: 5 })),
    "Aarav's train has left",
    '12951 Mumbai Rajdhani left Mumbai Central at 17:00, 5 min late. Due in New Delhi at 08:32.',
  ],
  [friendApproachingText('Aarav', train, view(), nows[0]!), "Aarav's train is nearly there", '12951 Mumbai Rajdhani is due in New Delhi at 08:32, in about 25 min.'],
  [friendApproachingText('Aarav', train, view(), nows[1]!), "Aarav's train is nearly there", '12951 Mumbai Rajdhani is due in New Delhi at 08:32, in about 1 h.'],
  [
    friendApproachingText('Aarav', train, view(), nows[2]!),
    "Aarav's train is nearly there",
    '12951 Mumbai Rajdhani is due in New Delhi at 08:32, in about 1 h 10 min.',
  ],
  [friendDelayText('Aarav', train, view({ status: 'upcoming' })), "Aarav's train is on time", '12951 Mumbai Rajdhani is back on time. Leaves Mumbai Central at 17:00.'],
  [friendDelayText('Aarav', train, view()), "Aarav's train is on time", '12951 Mumbai Rajdhani is back on time. Due in New Delhi at 08:32.'],
  [
    friendDelayText('Aarav', train, view({ status: 'upcoming', delay: 15 })),
    "Aarav's train is running late",
    '12951 Mumbai Rajdhani is running 15 min late. Leaves Mumbai Central at 17:00.',
  ],
  [
    friendDelayText('Aarav', train, view({ delay: 35 })),
    "Aarav's train is running late",
    '12951 Mumbai Rajdhani is running 35 min late. Due in New Delhi at 08:32.',
  ],
  [friendCancelledText('Aarav', train, '2026-12-09'), "Aarav's train is cancelled", '12951 Mumbai Rajdhani on 9 Dec is cancelled.'],
  [friendPlatformText('Aarav', train, view(), false), "Platform for Aarav's train", 'Platform 3 at New Delhi for 12951 Mumbai Rajdhani.'],
  [friendPlatformText('Aarav', train, view(), true), "Platform for Aarav's train", 'Platform changed to 3 at New Delhi for 12951 Mumbai Rajdhani.'],
];

const placeholders = (key: string): number => key.match(/%@/g)?.length ?? 0;

describe('alert texts', () => {
  const all: LocalizedText[] = [...cases.map(([text]) => text), ...friendCases.flatMap(([text]) => [text.title, text.body])];

  it('read in English as before', () => {
    for (const [text, english] of cases) expect(text.text).toBe(english);
    for (const [text, title, body] of friendCases) expect([text.title.text, text.body.text]).toEqual([title, body]);
  });

  it('are their template filled with their values, one value per %@, values only strings', () => {
    for (const text of all) {
      expect(formatTemplate(text.key, text.args), text.key).toBe(text.text);
      expect(placeholders(text.key), text.key).toBe(text.args.length);
      expect(text.key, text.key).not.toMatch(/%(?!@)/);
      expect(text.args.every((arg) => typeof arg === 'string')).toBe(true);
    }
  });

  it('use only templates in the translation catalog, and every template there is used', () => {
    const used = new Set(all.map((text) => text.key));
    expect([...used].filter((key) => !PUSH_CATALOG.has(key))).toEqual([]);
    expect([...PUSH_CATALOG].filter((key) => !used.has(key))).toEqual([]);
  });

  it('fills positions as translations may reorder them', () => {
    expect(formatTemplate('%2$@ से %1$@', ['Mumbai Central', '17:00'])).toBe('17:00 से Mumbai Central');
    expect(localized('%@ % %%', 'a').text).toBe('a % %');
    expect(formatTemplate('Chart prepared. %@.', ['%@'])).toBe('Chart prepared. %@.');
  });
});
