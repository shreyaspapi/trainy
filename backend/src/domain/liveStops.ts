/**
 * Matching live stop updates to timetable stops when the provider names
 * stops without codes (irctc.dev's live status). Pure.
 *
 * Names differ in spelling and case between sources ("KSR BENGALURU",
 * "Ksr Bengaluru", "V Lakshmibai Jhansi Jhs" for VIRANGANA LAKSHMIBAI JHANSI),
 * and the live list can contain places where the train does not stop (the
 * last reported location). So each update is looked for among the next few
 * timetable stops, in running order, by name or by distance; updates that
 * match nothing are dropped.
 */
import type { LiveSnapshot, LiveStopUpdate, Timetable } from './model.js';

/** How many timetable stops ahead of the last match an update may match. */
const LOOKAHEAD = 4;
/** Distances (km) closer than this count as the same station. */
const DISTANCE_TOLERANCE_KM = 2;

const NOISE = new Set(['JN', 'JN.', 'JUNCTION', 'JCT', 'RLY', 'RAILWAY', 'STATION', 'STN', 'RS', 'HALT', 'TRM', 'TERMINUS', 'TERMINAL', 'T']);
const SYNONYMS: Record<string, string> = { CANTT: 'CANT', CANTONMENT: 'CANT', RD: 'ROAD', NGR: 'NAGAR', H: 'HAZRAT' };

/** Upper-case words of a station name, without punctuation and filler such as "Jn". */
export function stationNameTokens(name: string): string[] {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word !== '' && !NOISE.has(word))
    .map((word) => SYNONYMS[word] ?? word);
}

/** True when two station names very likely mean the same station. */
export function sameStationName(a: string, b: string): boolean {
  const left = stationNameTokens(a);
  const right = stationNameTokens(b);
  if (left.length === 0 || right.length === 0) return false;
  if (left.join(' ') === right.join(' ')) return true;
  // Overlap of the significant words, relative to the shorter name ("Lakshmibai Jhansi").
  const significant = (words: string[]) => new Set(words.filter((word) => word.length >= 3));
  const a3 = significant(left);
  const b3 = significant(right);
  const smaller = Math.min(a3.size, b3.size);
  if (smaller === 0) return false;
  let shared = 0;
  for (const word of a3) if (b3.has(word)) shared += 1;
  return shared / smaller >= 0.6 && shared >= Math.min(2, smaller);
}

/**
 * The snapshot with every stop update carrying a timetable code. Updates that
 * already have a code are kept as they are; the others are matched or dropped.
 */
export function resolveLiveStops(timetable: Timetable, live: LiveSnapshot): LiveSnapshot {
  if (live.stops.every((update) => update.code !== null)) return live;

  const stops: LiveStopUpdate[] = [];
  let cursor = 0;
  for (const update of live.stops) {
    if (update.code !== null) {
      stops.push(update);
      const at = timetable.stops.findIndex((stop) => stop.code === update.code);
      if (at >= 0) cursor = at + 1;
      continue;
    }
    const end = Math.min(timetable.stops.length, cursor + LOOKAHEAD);
    let match = -1;
    for (let index = cursor; index < end && match < 0; index += 1) {
      const stop = timetable.stops[index]!;
      if (update.name && sameStationName(update.name, stop.name)) match = index;
    }
    for (let index = cursor; index < end && match < 0; index += 1) {
      const stop = timetable.stops[index]!;
      const distance = update.distanceKm;
      if (
        distance !== null &&
        distance !== undefined &&
        stop.distanceKm !== null &&
        Math.abs(stop.distanceKm - distance) <= DISTANCE_TOLERANCE_KM
      ) {
        match = index;
      }
    }
    if (match < 0) continue;
    stops.push({ ...update, code: timetable.stops[match]!.code });
    cursor = match + 1;
  }
  return { ...live, stops };
}
