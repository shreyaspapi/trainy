/**
 * RailProvider backed by irctc.dev. Each method is one upstream request,
 * except a live status without a date, which may take two (see `getLiveStatus`).
 *
 * Not served (the router asks the next provider): track geometry, coach
 * formation, PNR confirmation chance, punctuality history, and train search by
 * partial number. Outbound requests carry only the lookup itself and the key.
 */
import type { BoardHours, PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import { NotFoundError, UnsupportedCapabilityError } from '../../domain/errors.js';
import type {
  LiveSnapshot,
  LonLat,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TrainDisruption,
} from '../../domain/model.js';
import { addDays, istDateOf, systemClock, type Clock } from '../../domain/time.js';
import type { Capability, RailProvider } from '../RailProvider.js';
import { segment } from './client.js';
import type { IrctcDevGetter } from './keyPool.js';
import {
  mapDisruptions,
  mapLiveStatus,
  mapPnrStatus,
  mapScheduleToSummary,
  mapStationBoard,
  mapStationSearch,
  mapTimetable,
  mapTrainSearch,
  mapTrainsBetween,
  previousRunMayBeRunning,
} from './mappers.js';
import {
  CancelledBody,
  LiveBody,
  PnrBody,
  ScheduleBody,
  StationLiveBody,
  StationSearchBody,
  TrainNameSearchBody,
  TrainsBetweenBody,
} from './schemas.js';

const SEARCH_LIMIT = 10;

/** Capabilities irctc.dev has no endpoint for. */
export const IRCTCDEV_UNSUPPORTED: ReadonlySet<Capability> = new Set<Capability>([
  'getRouteGeometry',
  'getFormation',
  'getPnrPrediction',
  'getPunctuality',
]);

const unsupported = (what: string): UnsupportedCapabilityError =>
  new UnsupportedCapabilityError(`irctc.dev has no ${what}.`);

export class IrctcDevProvider implements RailProvider {
  readonly name = 'irctcdev' as const;

  constructor(
    private readonly client: IrctcDevGetter,
    private readonly clock: Clock = systemClock,
  ) {}

  supports(capability: Capability): boolean {
    return !IRCTCDEV_UNSUPPORTED.has(capability);
  }

  /**
   * Name search upstream ignores numbers (a real call for `12951` returned
   * nothing), so a full train number is looked up through its schedule and a
   * partial one is left to the next provider.
   */
  async searchTrains(query: string): Promise<TrainSummary[]> {
    const q = query.trim();
    if (/^\d{5}$/.test(q)) {
      try {
        return mapScheduleToSummary(await this.client.get(`/api/v1/trains/${segment(q)}`, {}, ScheduleBody, 'schedule'));
      } catch (error) {
        if (error instanceof NotFoundError) return [];
        throw error;
      }
    }
    if (/\d/.test(q)) throw unsupported('search by partial train number');
    const body = await this.client.get('/api/v1/trains/search/name', { name: q }, TrainNameSearchBody, 'lookup');
    return mapTrainSearch(body).slice(0, SEARCH_LIMIT);
  }

  async searchStations(query: string): Promise<StationRef[]> {
    const body = await this.client.get('/api/v1/trains/stations', { q: query.trim() }, StationSearchBody, 'lookup');
    return mapStationSearch(body).slice(0, SEARCH_LIMIT);
  }

  async getTimetable(trainNumber: string): Promise<Timetable> {
    return mapTimetable(await this.client.get(`/api/v1/trains/${segment(trainNumber)}`, {}, ScheduleBody, 'schedule'));
  }

  async getRouteGeometry(_trainNumber: string): Promise<LonLat[]> {
    throw unsupported('track geometry');
  }

  /**
   * Without `date` irctc.dev answers for the run starting today, even while
   * yesterday's run is still on the way (seen with 12627 at midday). So when
   * today's run has not started and yesterday's could still be running, that
   * one is asked for too and preferred when it is under way.
   */
  async getLiveStatus(trainNumber: string, date?: string): Promise<LiveSnapshot | null> {
    if (date !== undefined) return this.live(trainNumber, date);

    const now = this.clock.now();
    const today = istDateOf(now);
    const todays = await this.live(trainNumber, today);
    if (!todays || !previousRunMayBeRunning(todays, now)) return todays;
    const yesterdays = await this.live(trainNumber, addDays(today, -1)).catch((error: unknown) => {
      if (error instanceof NotFoundError) return null;
      throw error;
    });
    return yesterdays?.status === 'running' ? yesterdays : todays;
  }

  private async live(trainNumber: string, date: string): Promise<LiveSnapshot | null> {
    const body = await this.client.get(`/api/v1/live/${segment(trainNumber)}`, { date }, LiveBody, 'live');
    return mapLiveStatus(body.data, date);
  }

  async getFormation(_trainNumber: string): Promise<string[]> {
    throw unsupported('coach formation');
  }

  async getPnrStatus(pnr: string): Promise<PnrStatus> {
    return mapPnrStatus(await this.client.get(`/api/v1/pnr/${segment(pnr)}`, {}, PnrBody, 'pnr'));
  }

  async getPnrPrediction(_pnr: string): Promise<number | null> {
    throw unsupported('PNR confirmation prediction');
  }

  async getStationBoard(stationCode: string, hours: BoardHours): Promise<StationBoardData> {
    const body = await this.client.get(`/api/v1/live/station/${segment(stationCode)}`, { hours }, StationLiveBody, 'live');
    return mapStationBoard(body, stationCode, this.clock.now());
  }

  async getTrainsBetween(from: string, to: string, date: string): Promise<TrainBetween[]> {
    const body = await this.client.get('/api/v1/trains/search', { from, to, date }, TrainsBetweenBody, 'lookup');
    return mapTrainsBetween(body, date);
  }

  async getPunctuality(_trainNumber: string): Promise<PunctualityStats> {
    throw unsupported('punctuality history');
  }

  async getDisruptions(): Promise<TrainDisruption[]> {
    return mapDisruptions(await this.client.get('/api/v1/trains/cancelled', {}, CancelledBody, 'cancelled'));
  }
}
