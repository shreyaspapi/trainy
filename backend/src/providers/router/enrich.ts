/**
 * Enrichment: when a provider answers but leaves optional fields empty, the
 * router may ask a later provider for the same thing and fill the gaps. Only
 * capabilities listed here are enriched, and only while the later provider
 * has budget. The merged answer is what the service caches.
 *
 * Only the timetable is enriched: it is cached for 24 h, so filling platforms
 * and the coach order costs one request per train per day. Live status is not:
 * it is refreshed every few minutes, and projection already places a train
 * without coordinates between its stops.
 */
import type { Timetable } from '../../domain/model.js';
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
    return {
      ...primary,
      distanceKm: primary.distanceKm ?? extra.distanceKm,
      durationMinutes: primary.durationMinutes ?? extra.durationMinutes,
      stops: primary.stops.map((stop) => {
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
      }),
      formation: primary.formation.length > 0 ? primary.formation : extra.formation,
    };
  },
};

export const ENRICHERS: { [K in Capability]?: Enricher<K> } = {
  getTimetable: timetableEnricher,
};
