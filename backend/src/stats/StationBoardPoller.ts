/**
 * Reads the live boards of India's hub stations on a schedule, so the
 * station delay board (`GET /v1/stations/stats`) has data whether or not
 * anyone has opened those stations lately.
 *
 * One board at a time, spread evenly: with 60 hubs and a 12 hour cycle that is
 * one board every 12 minutes, about 120 provider requests a day. It shares the
 * month's quota with live status and PNR lookups, which matter more, so keep
 * it a small part of that. The boards go
 * through `RailService`, so they are cached, counted against each provider's
 * budget and recorded by the stats observer like any other board read.
 */
import type { RailService } from '../services/RailService.js';
import { MINUTE_MS } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';

/** About ten hubs per region, the busiest first. */
export const HUB_STATIONS: readonly string[] = [
  // North
  'NDLS', 'DLI', 'NZM', 'ANVT', 'CNB', 'LKO', 'PRYJ', 'BSB', 'DDU', 'AGC', 'JP', 'CDG', 'ASR', 'JAT', 'GKP',
  // West
  'MMCT', 'CSMT', 'LTT', 'BDTS', 'KYN', 'ADI', 'ST', 'BRC', 'PUNE', 'RJT', 'MAO',
  // Central
  'BPL', 'RKMP', 'JBP', 'GWL', 'RTM', 'INDB', 'NGP', 'R', 'BSP', 'KOTA',
  // East
  'HWH', 'SDAH', 'PNBE', 'DHN', 'RNC', 'TATA', 'BBS', 'NJP', 'GAYA',
  // Northeast
  'GHY', 'DBRG',
  // South
  'SBC', 'YPR', 'MAS', 'SC', 'HYB', 'BZA', 'VSKP', 'TPTY', 'CBE', 'MDU', 'ERS', 'TVC', 'CLT',
];

export interface StationBoardPollerOptions {
  rail: RailService;
  logger?: Logger;
  stations?: readonly string[];
  /** How often each station is read, in minutes; 0 turns polling off. */
  cycleMinutes: number;
}

export class StationBoardPoller {
  private readonly rail: RailService;
  private readonly logger: Logger;
  private readonly stations: readonly string[];
  private readonly everyMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private next = 0;
  private busy = false;

  constructor(options: StationBoardPollerOptions) {
    this.rail = options.rail;
    this.logger = options.logger ?? silentLogger;
    this.stations = [...new Set((options.stations ?? HUB_STATIONS).map((code) => code.trim().toUpperCase()).filter(Boolean))];
    this.everyMs = this.stations.length === 0 || options.cycleMinutes <= 0 ? 0 : Math.max(MINUTE_MS / 2, (options.cycleMinutes * MINUTE_MS) / this.stations.length);
  }

  /** Milliseconds between two board reads; 0 when polling is off. */
  get intervalMs(): number {
    return this.everyMs;
  }

  start(): void {
    if (this.timer || this.everyMs === 0) return;
    this.timer = setInterval(() => void this.tick(), this.everyMs);
    this.timer.unref?.();
    this.logger.info({ stations: this.stations.length, everySeconds: Math.round(this.everyMs / 1000) }, 'station board polling started');
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Reads the next station's board. Never throws; a failure waits for the station's next turn. */
  async tick(): Promise<void> {
    if (this.busy || this.stations.length === 0) return;
    this.busy = true;
    const code = this.stations[this.next % this.stations.length]!;
    this.next = (this.next + 1) % this.stations.length;
    try {
      await this.rail.getStationBoard(code, 'departures', 8);
    } catch (error) {
      this.logger.warn({ station: code, err: (error as Error).message }, 'station board poll failed');
    } finally {
      this.busy = false;
    }
  }
}
