/**
 * The port. Everything above this line (services, HTTP) only knows this
 * interface; everything below it (RailRadar, the sample data, a future SDK)
 * implements it.
 *
 * Rules for implementations:
 * - One method is one capability and, for a network provider, ideally one upstream request.
 * - Return domain types only. Station codes upper-case, timestamps ISO 8601 +05:30.
 * - Throw `NotFoundError` for things that do not exist, `RateLimitedError` when
 *   a rate limit or our budget refuses the request, `ProviderBlockedError` when
 *   the provider refuses our key or credits (401/402/403), `UnsupportedCapabilityError`
 *   for something it cannot answer, and `UpstreamUnavailableError` for every other failure.
 *   The router (`router/ProviderRouter.ts`) moves on to the next provider on all but "not found".
 * - Never cache: the services do that.
 */
import type { BoardHours, PnrStatus, ProviderName, StationRef, TrainBetween, TrainSummary } from '../domain/contract.js';
import type {
  LiveSnapshot,
  LonLat,
  PunctualityStats,
  StationBoardData,
  Timetable,
  TrainDisruption,
} from '../domain/model.js';

/** Every capability of the port, i.e. every method a provider answers. */
export const CAPABILITIES = [
  'searchTrains',
  'searchStations',
  'getTimetable',
  'getRouteGeometry',
  'getLiveStatus',
  'getFormation',
  'getPnrStatus',
  'getPnrPrediction',
  'getStationBoard',
  'getTrainsBetween',
  'getPunctuality',
  'getDisruptions',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface RailProvider {
  /** Reported as `meta.source` and by `/health`. */
  readonly name: ProviderName;

  /**
   * Whether this provider can answer a capability at all. Omitted means
   * "everything". A provider may also throw `UnsupportedCapabilityError` for
   * one particular call (e.g. a search form it cannot handle).
   */
  supports?(capability: Capability): boolean;

  /**
   * Upper bound, in milliseconds, on how long any answer of this provider may
   * be cached. The sample provider generates data relative to "now", so it sets
   * a short cap; real providers leave it undefined.
   */
  readonly maxCacheTtlMs?: number;

  searchTrains(query: string): Promise<TrainSummary[]>;

  searchStations(query: string): Promise<StationRef[]>;

  /** The date-independent schedule of a train, halting stops only. */
  getTimetable(trainNumber: string): Promise<Timetable>;

  /** Track geometry as `[lon, lat]` points; `[]` when the provider has none. */
  getRouteGeometry(trainNumber: string): Promise<LonLat[]>;

  /**
   * Live state of one run. `date` is the journey start date at the origin;
   * omit it to let the provider pick the current run. `null` when the provider
   * has nothing to say about that run.
   */
  getLiveStatus(trainNumber: string, date?: string): Promise<LiveSnapshot | null>;

  /** Coach order from the engine. Only called when the timetable carries no formation. */
  getFormation(trainNumber: string): Promise<string[]>;

  /** PNR status with `confirmationChance: null`; the chance is a separate capability. */
  getPnrStatus(pnr: string): Promise<PnrStatus>;

  /** Probability (0..1) that a waitlisted PNR gets confirmed; `null` when unknown. */
  getPnrPrediction(pnr: string): Promise<number | null>;

  /** Every train calling at a station in the coming `hours`, with arrival and departure. */
  getStationBoard(stationCode: string, hours: BoardHours): Promise<StationBoardData>;

  /** Trains from one station to another; `date` is the departure date at `from`. */
  getTrainsBetween(from: string, to: string, date: string): Promise<TrainBetween[]>;

  getPunctuality(trainNumber: string): Promise<PunctualityStats>;

  /** Current cancellations, diversions and similar across the network. */
  getDisruptions(): Promise<TrainDisruption[]>;
}

export type CapabilityArgs<K extends Capability> = Parameters<RailProvider[K]>;
export type CapabilityResult<K extends Capability> = Awaited<ReturnType<RailProvider[K]>>;

/** An answer together with the provider that actually gave it. */
export interface Sourced<T> {
  value: T;
  source: ProviderName;
}

/** A provider that delegates to others (the router) and can say who answered. */
export interface SourcedRailProvider extends RailProvider {
  callSourced<K extends Capability>(capability: K, ...args: CapabilityArgs<K>): Promise<Sourced<CapabilityResult<K>>>;
}

const isSourced = (provider: RailProvider): provider is SourcedRailProvider =>
  typeof (provider as Partial<SourcedRailProvider>).callSourced === 'function';

/** Calls one capability and reports which provider answered it. */
export async function callSourced<K extends Capability>(
  provider: RailProvider,
  capability: K,
  ...args: CapabilityArgs<K>
): Promise<Sourced<CapabilityResult<K>>> {
  if (isSourced(provider)) return provider.callSourced(capability, ...args);
  const method = provider[capability] as (...input: CapabilityArgs<K>) => Promise<CapabilityResult<K>>;
  return { value: await method.apply(provider, args), source: provider.name };
}
