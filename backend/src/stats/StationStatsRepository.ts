/**
 * Storage for station delay observations: an in-memory implementation
 * (tests) and a JSON-file one (production), like the shares. The service
 * keeps everything in memory and writes a snapshot now and then, so a restart
 * does not wipe the last 36 hours.
 */
import { z } from 'zod';
import { readJsonFile, writeJsonFile } from '../jsonFile.js';

const stationCode = z.string().regex(/^[A-Z0-9]{1,10}$/);

/** One arrival or departure of a train at a station, as last seen. */
export const StationObservationSchema = z.strictObject({
  station: stationCode,
  trainNumber: z.string().regex(/^\d{5}$/),
  /** IST date of the scheduled arrival or departure at this station (so a board and a train name the same event alike). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(['arr', 'dep']),
  /** Minutes late; early counts as 0. 0 when cancelled. */
  delayMinutes: z.number().int().min(0),
  cancelled: z.boolean(),
  /** Epoch ms when it happened or is now expected to (the scheduled time when cancelled). */
  at: z.number(),
});
export type StationObservation = z.infer<typeof StationObservationSchema>;

/** What was learnt about a station from the data that named it. */
export const StationInfoSchema = z.strictObject({
  name: z.string().min(1),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
});
export type StationInfo = z.infer<typeof StationInfoSchema>;

export interface StoredStationStats {
  observations: StationObservation[];
  stations: Record<string, StationInfo>;
}

export interface StationStatsRepository {
  /** What was saved last; empty when nothing was. */
  load(): StoredStationStats;
  /** Replaces what is stored. */
  save(stats: StoredStationStats): void;
}

const empty = (): StoredStationStats => ({ observations: [], stations: {} });

export class MemoryStationStatsRepository implements StationStatsRepository {
  private stored: StoredStationStats = empty();

  load(): StoredStationStats {
    return structuredClone(this.stored);
  }

  save(stats: StoredStationStats): void {
    this.stored = structuredClone(stats);
  }
}

/** `DATA_DIR/station-stats.json`. Entries that no longer parse are dropped. */
export class JsonFileStationStatsRepository implements StationStatsRepository {
  constructor(private readonly filePath: string) {}

  load(): StoredStationStats {
    const saved = readJsonFile(this.filePath);
    const stats = empty();
    if (typeof saved !== 'object' || saved === null) return stats;
    const { observations, stations } = saved as { observations?: unknown; stations?: unknown };
    if (Array.isArray(observations)) {
      for (const candidate of observations) {
        const parsed = StationObservationSchema.safeParse(candidate);
        if (parsed.success) stats.observations.push(parsed.data);
      }
    }
    if (typeof stations === 'object' && stations !== null) {
      for (const [code, candidate] of Object.entries(stations)) {
        const parsed = StationInfoSchema.safeParse(candidate);
        if (parsed.success && stationCode.safeParse(code).success) stats.stations[code] = parsed.data;
      }
    }
    return stats;
  }

  save(stats: StoredStationStats): void {
    // Up to 50,000 entries: written compact.
    writeJsonFile(this.filePath, stats, { compact: true });
  }
}
