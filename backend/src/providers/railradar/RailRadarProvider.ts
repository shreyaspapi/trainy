/**
 * RailProvider backed by the RailRadar REST API. Each method is exactly one
 * upstream request: the client fetches and validates, a mapper translates.
 *
 * Outbound requests carry only what the lookup needs (train number, station
 * code, date, search text, PNR) and the API key. Nothing about the app user.
 */
import type { BoardHours, PnrStatus, StationRef, TrainBetween, TrainSummary } from '../../domain/contract.js';
import type {
  LiveSnapshot,
  LonLat,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TrainDisruption,
} from '../../domain/model.js';
import type { RailProvider } from '../RailProvider.js';
import { segment, type RailRadarClient } from './client.js';
import {
  mapCoachPosition,
  mapDisruptions,
  mapFormation,
  mapLiveStatus,
  mapPnrPrediction,
  mapPnrStatus,
  mapPunctuality,
  mapRouteGeometry,
  mapStationBoard,
  mapStationSearch,
  mapTimetable,
  mapTrainSearch,
  mapTrainsBetween,
  type CoachPositionAtStation,
} from './mappers.js';
import {
  CoachCompositionData,
  DelayData,
  ExceptionsData,
  LiveData,
  PnrData,
  PnrPredictionData,
  RouteData,
  ScheduleData,
  StationCoachPositionData,
  StationLiveData,
  StationSearchData,
  TrainSearchData,
  TrainsBetweenData,
} from './schemas.js';

const SEARCH_LIMIT = 10;

export class RailRadarProvider implements RailProvider {
  readonly name = 'railradar' as const;

  constructor(private readonly client: RailRadarClient) {}

  async searchTrains(query: string): Promise<TrainSummary[]> {
    return mapTrainSearch(await this.client.get('/lookup/search/trains', { q: query, limit: SEARCH_LIMIT }, TrainSearchData));
  }

  async searchStations(query: string): Promise<StationRef[]> {
    return mapStationSearch(
      await this.client.get('/lookup/search/stations', { q: query, limit: SEARCH_LIMIT }, StationSearchData),
    );
  }

  /**
   * The full route, stations without a stop included: the halts make the
   * timetable and the rest become `passing`. Same single request as asking for halts only.
   */
  async getTimetable(trainNumber: string): Promise<Timetable> {
    return mapTimetable(await this.client.get(`/trains/${segment(trainNumber)}`, {}, ScheduleData));
  }

  async getRouteGeometry(trainNumber: string): Promise<LonLat[]> {
    return mapRouteGeometry(await this.client.get(`/trains/${segment(trainNumber)}/route`, { format: 'geojson' }, RouteData));
  }

  async getLiveStatus(trainNumber: string, date?: string): Promise<LiveSnapshot | null> {
    // Without `date` the upstream picks the run that is currently on the way.
    const query = { date, haltsOnly: true, includeCoordinates: true };
    return mapLiveStatus(await this.client.get(`/trains/${segment(trainNumber)}/live`, query, LiveData));
  }

  async getFormation(trainNumber: string): Promise<string[]> {
    return mapFormation(await this.client.get(`/trains/${segment(trainNumber)}/coaches`, {}, CoachCompositionData));
  }

  /** Platform and coach order at one station. Not part of the port; see `mapCoachPosition`. */
  async getCoachPosition(trainNumber: string, stationCode: string): Promise<CoachPositionAtStation> {
    const path = `/trains/${segment(trainNumber)}/coaches/${segment(stationCode)}`;
    return mapCoachPosition(await this.client.get(path, {}, StationCoachPositionData));
  }

  async getPnrStatus(pnr: string): Promise<PnrStatus> {
    return mapPnrStatus(await this.client.get(`/pnr/${segment(pnr)}`, {}, PnrData));
  }

  async getPnrPrediction(pnr: string): Promise<number | null> {
    return mapPnrPrediction(await this.client.get(`/pnr/${segment(pnr)}/prediction`, {}, PnrPredictionData));
  }

  async getStationBoard(stationCode: string, hours: BoardHours): Promise<StationBoardData> {
    return mapStationBoard(await this.client.get(`/stations/${segment(stationCode)}/live`, { hours }, StationLiveData));
  }

  async getTrainsBetween(from: string, to: string, date: string): Promise<TrainBetween[]> {
    const path = `/trains/between/${segment(from)}/${segment(to)}`;
    return mapTrainsBetween(await this.client.get(path, { date }, TrainsBetweenData), date);
  }

  async getPunctuality(trainNumber: string): Promise<PunctualityStats> {
    return mapPunctuality(await this.client.get(`/trains/${segment(trainNumber)}/delay`, {}, DelayData));
  }

  async getDisruptions(): Promise<TrainDisruption[]> {
    return mapDisruptions(await this.client.get('/trains/exceptions', { type: 'all' }, ExceptionsData));
  }
}
