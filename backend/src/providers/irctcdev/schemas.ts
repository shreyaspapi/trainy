/**
 * zod schemas for irctc.dev response bodies. Written from the OpenAPI document
 * (https://irctc.dev/openapi.json), the fuller examples on https://irctc.dev/docs,
 * and real responses captured in December 2026 (trimmed copies are under
 * `test/fixtures/irctcdev`).
 *
 * They are lenient on purpose: only fields the mappers read are listed
 * (unknown keys are dropped), and everything except the identifiers accepts
 * `null` and absence, so a harmless upstream change does not take an endpoint down.
 */
import { z } from 'zod';

/** Numbers sometimes arrive as strings (`"distance": "631"`). */
const numeric = z.union([z.number(), z.string()]).nullish();
const text = z.string().nullish();

// GET /api/v1/trains/{trainNo}
export const ScheduleBody = z.object({
  data: z.object({
    trainNo: z.string(),
    trainName: z.string(),
    runningDays: z.array(z.string()).nullish(),
    totalDistance: numeric,
    originCode: text,
    destinationCode: text,
    stations: z.array(
      z.object({
        seq: z.number().nullish(),
        code: z.string(),
        name: text,
        arrival: text,
        departure: text,
        /** Minutes after midnight of the arrival's own day. */
        arrivalMin: z.number().nullish(),
        departureMin: z.number().nullish(),
        /** Days after the origin's departure day (0 = same day). Seen as the departure's day. */
        dayOffset: z.number().nullish(),
        arrivalDayOffset: z.number().nullish(),
        distanceKm: numeric,
        lat: z.number().nullish(),
        lng: z.number().nullish(),
        platform: z.union([z.string(), z.number()]).nullish(),
      }),
    ),
  }),
});
export type IdScheduleBody = z.infer<typeof ScheduleBody>;

// GET /api/v1/trains/search/name
export const TrainNameSearchBody = z.object({
  data: z.array(z.object({ trainNo: z.string(), trainName: z.string() })),
});
export type IdTrainNameSearchBody = z.infer<typeof TrainNameSearchBody>;

// GET /api/v1/trains/stations
export const StationSearchBody = z.object({
  data: z.array(z.object({ code: z.string(), name: text })),
});
export type IdStationSearchBody = z.infer<typeof StationSearchBody>;

// GET /api/v1/live/{trainNo}
export const LiveBody = z.object({
  data: z
    .object({
      trainNumber: text,
      trainName: text,
      /** Name of the last reported place; may be a station where the train does not stop. */
      currentLocation: text,
      /** Seen: "yet to start", "departed from". */
      locationStatus: text,
      currentDelayMin: z.number().nullish(),
      /** IST wall clock, e.g. `10 Dec 2026 12:28`. */
      lastUpdated: text,
      /** When irctc.dev cached the answer, ISO 8601 UTC. */
      updatedAt: text,
      stops: z
        .array(
          z.object({
            stationName: z.string(),
            /** Not sent today; read if it ever appears. */
            stationCode: text,
            day: z.number().nullish(),
            /** `DD-Mon` without a year, e.g. `10-Dec`: the calendar date of this stop's times. */
            date: text,
            /** Actual time once passed, estimated before; scheduled only while the run has not started. */
            arrives: text,
            departs: text,
            delayMin: z.number().nullish(),
            /** Seen: "passed", "current", "upcoming". */
            status: text,
            distanceKm: numeric,
            platform: z.union([z.string(), z.number()]).nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});
export type IdLiveBody = z.infer<typeof LiveBody>;
export type IdLiveData = NonNullable<IdLiveBody['data']>;

// GET /api/v1/live/station/{stationCode}
const BoardSide = z.object({
  isSource: z.boolean().nullish(),
  isDestination: z.boolean().nullish(),
  /** `HH:MM`. */
  scheduled: text,
  /** `HH:MM`, with a trailing `*` when it is an estimate rather than an actual time. */
  actualOrEstimated: text,
  delayMinutes: z.number().nullish(),
  /** Seen: ON_TIME, DELAYED, SOURCE, DESTINATION. */
  status: text,
});

export const StationLiveBody = z.object({
  stationCode: text,
  stationName: text,
  /** ISO 8601 UTC instant the board was read; anchors the bare clock times to dates. */
  queryTime: text,
  trains: z.array(
    z.object({
      trainNo: z.string(),
      trainName: text,
      /** `ORIGIN-DESTINATION` codes, e.g. `DBRG-NDLS`. */
      route: text,
      platform: z
        .union([
          z.object({ number: z.union([z.string(), z.number()]).nullish(), isProvisional: z.boolean().nullish() }),
          z.string(),
          z.number(),
        ])
        .nullish(),
      arrival: BoardSide.nullish(),
      departure: BoardSide.nullish(),
    }),
  ),
});
export type IdStationLiveBody = z.infer<typeof StationLiveBody>;

// GET /api/v1/trains/search?from&to&date
export const TrainsBetweenBody = z.object({
  data: z.array(
    z.object({
      trainNo: z.string(),
      trainName: z.string(),
      departure: text,
      arrival: text,
      durationMin: numeric,
      runningDays: z.array(z.string()).nullish(),
      /** Always `[]` in the docs and in real answers; read in case it fills up. */
      classes: z.array(z.union([z.string(), z.object({ code: z.string() })])).nullish(),
      /** Day of the departure at `from`, counted from the train's origin (0 = same day). */
      fromStationDayOffset: z.number().nullish(),
      toStationDayOffset: z.number().nullish(),
    }),
  ),
});
export type IdTrainsBetweenBody = z.infer<typeof TrainsBetweenBody>;

// GET /api/v1/pnr/{pnr} (from the documentation only: never called with a real PNR)
const PnrStation = z.union([z.object({ code: z.string(), name: text }), z.string()]);

export const PnrBody = z.object({
  data: z.object({
    pnr: z.string(),
    trainNumber: z.string(),
    trainName: z.string(),
    from: PnrStation.nullish(),
    to: PnrStation.nullish(),
    boardingPoint: PnrStation.nullish(),
    /** e.g. `Nov 23, 2026 10:05:00 AM`. */
    journeyDate: z.string(),
    class: z.string(),
    /** e.g. `chart not prepared`, `CHART PREPARED`. */
    chartStatus: z.union([z.string(), z.boolean()]).nullish(),
    fare: numeric,
    bookingFare: numeric,
    passengers: z.array(
      z.object({
        number: z.number().nullish(),
        status: text,
        bookingStatus: text,
        currentStatus: text,
        coach: text,
        seat: numeric,
        berthNumber: numeric,
        /** e.g. `LOWER BERTH`. */
        berth: text,
        /** e.g. `CNF/S4/65/LB`. */
        raw: text,
      }),
    ),
  }),
});
export type IdPnrBody = z.infer<typeof PnrBody>;

// GET /api/v1/trains/cancelled (from the documentation)
export const CancelledBody = z.object({
  trains: z.array(
    z.object({
      trainNumber: z.string(),
      isPartial: z.boolean().nullish(),
      cancellationType: text,
      cancelledFromStation: text,
      cancelledToStation: text,
      /** `DD-MM-YYYY`. */
      startDate: text,
    }),
  ),
});
export type IdCancelledBody = z.infer<typeof CancelledBody>;
