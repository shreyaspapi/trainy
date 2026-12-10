/**
 * Enrichment: when a provider answers but leaves optional fields empty, the
 * router may ask a later provider for the same thing and fill the gaps. Only
 * capabilities listed here are enriched, and only while the later provider
 * has budget. The merged answer is what the service caches.
 *
 * Only the timetable is enriched: it is cached for 24 h, so filling platforms,
 * the coach order and the stations without a stop costs one request per train
 * per day. Live status is not: it is refreshed every few minutes, and
 * projection already places a train without coordinates between its stops.
 *
 * The stations without a stop never trigger enrichment on their own (a
 * provider that lists halts only would be asked in vain); they come along
 * when one of the other gaps does.
 */
import type { PassingPoint, Timetable, TimetableStop } from '../../domain/model.js';
import type { Capability, CapabilityResult } from '../RailProvider.js';

export interface Enricher<K extends Capability> {
  /** Whether the answer lacks something a later provider may have. */
  needs(value: CapabilityResult<K>): boolean;
  /** `primary` with its gaps filled from `extra`. Never overrides what `primary` has. */
  merge(primary: CapabilityResult<K>, extra: CapabilityResult<K>): CapabilityResult<K>;
}

export const timetableEnricher: Enricher<'getTimetable'> = {
  needs: (timetable) =>
    timetable.formation.length === 0 ||
    timetable.stops.every((stop) => stop.platform === null) ||
    timetable.stops.some((stop) => stop.lat === null || stop.lon === null),

  merge: (primary: Timetable, extra: Timetable): Timetable => {
    if (primary.number !== extra.number) return primary;
    const byCode = new Map(extra.stops.map((stop) => [stop.code, stop]));
    const stops = primary.stops.map((stop) => {
      const other = byCode.get(stop.code);
      if (!other) return stop;
      const hasPosition = stop.lat !== null && stop.lon !== null;
      return {
        ...stop,
        lat: hasPosition ? stop.lat : other.lat,
        lon: hasPosition ? stop.lon : other.lon,
        distanceKm: stop.distanceKm ?? other.distanceKm,
        platform: stop.platform ?? other.platform,
      };
    });
    return {
      ...primary,
      distanceKm: primary.distanceKm ?? extra.distanceKm,
      durationMinutes: primary.durationMinutes ?? extra.durationMinutes,
      stops: stops.map((stop, index) => {
        if (stop.passing?.length) return stop;
        const passing = passingBetween(extra.stops, stop, stops[index + 1]);
        return passing.length > 0 ? { ...stop, passing } : stop;
      }),
      formation: primary.formation.length > 0 ? primary.formation : extra.formation,
    };
  },
};

/**
 * The stations without a stop that `other` lists between `from` and `to`
 * (two stops of the primary timetable). A stop `other` halts at but the
 * primary does not counts as one too. Distances are moved onto the primary's
 * scale, since two providers can measure the same line slightly differently;
 * stations that do not then lie strictly between the two stops are left out.
 */
function passingBetween(other: readonly TimetableStop[], from: TimetableStop, to: TimetableStop | undefined): PassingPoint[] {
  if (!to || from.distanceKm === null || to.distanceKm === null || to.distanceKm <= from.distanceKm) return [];
  const a = other.findIndex((stop) => stop.code === from.code);
  const b = other.findIndex((stop) => stop.code === to.code);
  if (a < 0 || b <= a) return [];
  const otherFrom = other[a]!.distanceKm;
  const otherTo = other[b]!.distanceKm;
  if (otherFrom === null || otherTo === null || otherTo <= otherFrom) return [];

  const scale = (to.distanceKm - from.distanceKm) / (otherTo - otherFrom);
  const points: PassingPoint[] = [];
  for (let index = a; index < b; index += 1) {
    const stop = other[index]!;
    const between: (TimetableStop | PassingPoint)[] = index > a ? [stop, ...(stop.passing ?? [])] : (stop.passing ?? []);
    for (const point of between) {
      if (point.distanceKm === null) continue;
      const km = Math.round((from.distanceKm + (point.distanceKm - otherFrom) * scale) * 10) / 10;
      if (km > from.distanceKm && km < to.distanceKm) {
        points.push({ code: point.code, name: point.name, lat: point.lat, lon: point.lon, distanceKm: km });
      }
    }
  }
  return points;
}

export const ENRICHERS: { [K in Capability]?: Enricher<K> } = {
  getTimetable: timetableEnricher,
};
