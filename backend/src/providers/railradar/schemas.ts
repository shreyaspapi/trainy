/**
 * zod schemas for the `data` member of RailRadar responses, transcribed from
 * the OpenAPI document embedded in https://railradar.in/docs (December 2026).
 *
 * They are intentionally lenient: only the fields the mappers read are listed
 * (unknown keys are dropped), and anything the docs mark optional or nullable
 * accepts both `null` and absence, so a harmless upstream change does not take
 * an endpoint down.
 */
import { z } from 'zod';

/** Platforms are documented as strings (`"4"`, `"3,4"`); numbers are tolerated. */
const platform = z.union([z.string(), z.number()]).nullish();

const StationRef = z.object({
  code: z.string(),
  name: z.string().nullish(),
  lat: z.number().nullish(),
  lng: z.number().nullish(),
});
export type RrStationRef = z.infer<typeof StationRef>;

// GET /v1/trains/{number}
const TrainInfo = z.object({
  number: z.string(),
  name: z.string(),
  source: StationRef,
  destination: StationRef,
  distance: z.number().nullish(),
  duration: z.number().nullish(),
  coachPosition: z.string().nullish(),
  runDays: z.array(z.string()).nullish(),
});

export const ScheduleData = z.object({
  train: TrainInfo,
  route: z.array(
    z.object({
      sequence: z.number(),
      station: StationRef,
      arrival: z.string().nullish(),
      departure: z.string().nullish(),
      arrivalDay: z.number().nullish(),
      departureDay: z.number().nullish(),
      distance: z.number().nullish(),
      isHalt: z.boolean().nullish(),
      platform,
    }),
  ),
});
export type RrScheduleData = z.infer<typeof ScheduleData>;

// GET /v1/trains/{number}/route
export const RouteData = z.object({
  format: z.string().nullish(),
  geojson: z
    .object({ geometry: z.object({ coordinates: z.array(z.array(z.number())).nullish() }).nullish() })
    .nullish(),
  coordinates: z.array(z.array(z.number())).nullish(),
});
export type RrRouteData = z.infer<typeof RouteData>;

// GET /v1/trains/{number}/live
const HaltContext = z.object({ stationCode: z.string(), stationName: z.string().nullish() });

export const LiveData = z.object({
  trainNumber: z.string(),
  startDate: z.string(),
  lastUpdatedAt: z.string().nullish(),
  status: z.string(),
  delayMinutes: z.number().nullish(),
  currentLocation: z
    .object({
      stationCode: z.string(),
      stationName: z.string().nullish(),
      status: z.string().nullish(),
      isHalt: z.boolean().nullish(),
      distanceFromOriginKm: z.number().nullish(),
      coordinates: z.object({ lat: z.number().nullish(), lng: z.number().nullish() }).nullish(),
      speedKmh: z.number().nullish(),
      delayMinutes: z.number().nullish(),
    })
    .nullish(),
  previousHalt: HaltContext.nullish(),
  nextHalt: HaltContext.nullish(),
  route: z
    .array(
      z.object({
        sequence: z.number(),
        stationCode: z.string(),
        isHalt: z.boolean().nullish(),
        lat: z.number().nullish(),
        lng: z.number().nullish(),
        scheduledArrival: z.string().nullish(),
        scheduledDeparture: z.string().nullish(),
        actualArrival: z.string().nullish(),
        actualDeparture: z.string().nullish(),
        delayArrival: z.number().nullish(),
        delayDeparture: z.number().nullish(),
        status: z.string().nullish(),
        platform,
      }),
    )
    .nullish(),
});
export type RrLiveData = z.infer<typeof LiveData>;

// GET /v1/trains/{number}/coaches and /v1/trains/{number}/coaches/{station}
const CoachItem = z.object({ position: z.number(), code: z.string() });

export const CoachCompositionData = z.object({
  coachPosition: z.string().nullish(),
  rake: z.array(CoachItem).nullish(),
});
export type RrCoachCompositionData = z.infer<typeof CoachCompositionData>;

export const StationCoachPositionData = z.object({
  station: z.object({ code: z.string(), name: z.string().nullish(), platform }),
  formation: z.string().nullish(),
  rake: z.array(CoachItem).nullish(),
});
export type RrStationCoachPositionData = z.infer<typeof StationCoachPositionData>;

// GET /v1/pnr/{pnr}
export const PnrData = z.object({
  pnrNumber: z.string(),
  train: z.object({
    number: z.string(),
    name: z.string(),
    source: StationRef,
    destination: StationRef,
    boardingPoint: StationRef.nullish(),
    reservationUpto: StationRef.nullish(),
  }),
  journey: z.object({
    date: z.string(),
    class: z.string(),
    bookingFare: z.union([z.string(), z.number()]).nullish(),
  }),
  charting: z.object({ isPrepared: z.boolean() }),
  passengers: z.array(
    z.object({
      passengerNumber: z.number(),
      bookingStatus: z.string(),
      currentStatus: z.string(),
      coach: z.string().nullish(),
      berthNumber: z.number().nullish(),
      berthCode: z.string().nullish(),
      isConfirmed: z.boolean().nullish(),
    }),
  ),
});
export type RrPnrData = z.infer<typeof PnrData>;

// GET /v1/pnr/{pnr}/prediction
export const PnrPredictionData = z.object({ probability: z.number().nullish() });
export type RrPnrPredictionData = z.infer<typeof PnrPredictionData>;

// GET /v1/stations/{code}/live
export const StationLiveData = z.object({
  station: z.object({ code: z.string(), name: z.string().nullish() }),
  trains: z.array(
    z.object({
      train: z.object({ number: z.string(), name: z.string(), source: z.string(), destination: z.string() }),
      stop: z.object({
        arrival: z.string().nullish(),
        departure: z.string().nullish(),
        day: z.number().nullish(),
        isHalt: z.boolean().nullish(),
        platform,
      }),
      live: z.object({
        type: z.string(),
        startDate: z.string(),
        expectedArrivalTime: z.string().nullish(),
        expectedDepartureTime: z.string().nullish(),
        departedAt: z.string().nullish(),
        delayMinutes: z.number().nullish(),
      }),
    }),
  ),
});
export type RrStationLiveData = z.infer<typeof StationLiveData>;

// GET /v1/trains/between/{from}/{to}
export const TrainsBetweenData = z.object({
  trains: z.array(
    z.object({
      train: z.object({ number: z.string(), name: z.string() }),
      from: z.object({ departure: z.string().nullish(), day: z.number().nullish() }),
      to: z.object({ arrival: z.string().nullish(), day: z.number().nullish() }),
      duration: z.number().nullish(),
    }),
  ),
});
export type RrTrainsBetweenData = z.infer<typeof TrainsBetweenData>;

// GET /v1/trains/{number}/delay
export const DelayData = z.object({
  trainNumber: z.string(),
  summary: z
    .object({
      averageArrivalDelayMinutes: z.number().nullish(),
      averageDepartureDelayMinutes: z.number().nullish(),
      punctualityPercentage: z.number().nullish(),
    })
    .nullish(),
  route: z
    .array(
      z.object({
        stationCode: z.string(),
        stationName: z.string().nullish(),
        arrivalDelayMinutes: z.number().nullish(),
        delayArrival: z.number().nullish(),
      }),
    )
    .nullish(),
});
export type RrDelayData = z.infer<typeof DelayData>;

// GET /v1/trains/exceptions
const ExceptionLeaf = z.object({ type: z.string(), message: z.string().nullish() });

export const ExceptionsData = z.object({
  trains: z.array(
    z.object({
      trainNumber: z.string(),
      startDate: z.string().nullish(),
      primaryType: z.string().nullish(),
      message: z.string().nullish(),
      exceptions: z.array(ExceptionLeaf.extend({ multipleExceptions: z.array(ExceptionLeaf).nullish() })).nullish(),
    }),
  ),
});
export type RrExceptionsData = z.infer<typeof ExceptionsData>;

// GET /v1/lookup/search/trains and /v1/lookup/search/stations
export const TrainSearchData = z.array(z.object({ number: z.string(), name: z.string() }));
export type RrTrainSearchData = z.infer<typeof TrainSearchData>;

export const StationSearchData = z.array(z.object({ code: z.string(), name: z.string() }));
export type RrStationSearchData = z.infer<typeof StationSearchData>;
