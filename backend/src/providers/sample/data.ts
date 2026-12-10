/**
 * Believable static data behind the sample provider. Times here are relative
 * (minutes from "now" or from a train's departure); the provider turns them
 * into real timestamps on every request so the data always looks current.
 */
import type { ClassAvailability, LonLat, StationRef } from '../../domain/contract.js';

export interface SampleStop {
  code: string;
  name: string;
  lon: number;
  lat: number;
  km: number;
  platform: string;
  /** Minutes after the origin departure. */
  minutes: number;
  /** Stations up to the next stop where the train does not stop. */
  passing?: { code: string; name: string; lon: number; lat: number; km: number }[];
}

export interface SampleTrain {
  number: string;
  name: string;
  /** Origin departure relative to now, in minutes. Negative means already departed. */
  departsInMinutes: number;
  /**
   * Set for trains that leave at the same clock time every day (`HH:MM` IST);
   * `departsInMinutes` is then not used.
   */
  departsAt?: string;
  stops: SampleStop[];
  /** Track polyline; empty means "use the stop coordinates". */
  route: LonLat[];
  formation: string[];
  /** Where the train is while it is running. */
  position: { lon: number; lat: number; speedKmh: number; description: string } | null;
  punctuality: {
    averageDelayMinutes: number;
    onTimePercent: number;
    /** Average delay per stop, aligned with `stops`. */
    stationDelays: number[];
    /** Delay of the most recent runs, yesterday first. */
    recentDelays: number[];
  };
}

const stop = (
  code: string,
  name: string,
  lon: number,
  lat: number,
  km: number,
  platform: string,
  minutes: number,
): SampleStop => ({ code, name, lon, lat, km, platform, minutes });

const HOUR = 60;
const DAY = 24 * HOUR;

export const SAMPLE_TRAINS: readonly SampleTrain[] = [
  {
    number: '12951',
    name: 'Mumbai Rajdhani',
    // Running now: left 5 h 10 min ago, roughly a third of the way, near Godhra.
    departsInMinutes: -(5 * HOUR + 10),
    stops: [
      stop('MMCT', 'Mumbai Central', 72.82, 18.97, 0, '5', 0),
      stop('BVI', 'Borivali', 72.86, 19.23, 30, '6', 22),
      stop('ST', 'Surat', 72.84, 21.21, 263, '1', 163),
      {
        ...stop('BRC', 'Vadodara Jn', 73.18, 22.31, 392, '1', 246),
        passing: [
          { code: 'GDA', name: 'Godhra Jn', lon: 73.61, lat: 22.78, km: 466 },
          { code: 'DHD', name: 'Dahod', lon: 74.25, lat: 22.84, km: 540 },
          { code: 'MGN', name: 'Meghnagar', lon: 74.53, lat: 22.9, km: 567 },
        ],
      },
      stop('RTM', 'Ratlam Jn', 75.04, 23.33, 653, '4', 445),
      stop('KOTA', 'Kota Jn', 75.85, 25.18, 919, '1', 615),
      stop('NDLS', 'New Delhi', 77.22, 28.64, 1386, '3', 932),
    ],
    route: [
      [72.82, 18.97],
      [72.86, 19.23],
      [72.84, 21.21],
      [73.18, 22.31],
      [73.61, 22.78],
      [74.25, 22.84],
      [75.04, 23.33],
      [75.42, 23.46],
      [75.85, 25.18],
      [76.35, 26.02],
      [77.49, 27.22],
      [77.67, 27.49],
      [77.22, 28.64],
    ],
    formation: 'ENG LPR A5 A4 A3 A2 A1 AE1 H1 PC B11 B10 B9 B8 B7 B6 B5 B4 B3 B2 B1 LPR VP'.split(' '),
    position: { lon: 73.61, lat: 22.78, speedKmh: 118, description: 'Near Godhra' },
    punctuality: {
      averageDelayMinutes: 12,
      onTimePercent: 71,
      stationDelays: [0, 2, 5, 7, 9, 11, 12],
      recentDelays: [31, 0, 8, 12, 0, 22, 5],
    },
  },
  {
    number: '12302',
    name: 'Howrah Rajdhani',
    departsInMinutes: DAY + 18 * HOUR,
    stops: [
      stop('NDLS', 'New Delhi', 77.22, 28.64, 0, '9', 0),
      stop('CNB', 'Kanpur Central', 80.35, 26.45, 440, '1', 285),
      stop('PRYJ', 'Prayagraj Jn', 81.83, 25.44, 634, '6', 413),
      stop('DDU', 'Pt. DD Upadhyaya Jn', 83.12, 25.28, 787, '2', 540),
      stop('GAYA', 'Gaya Jn', 85.0, 24.8, 992, '1', 672),
      stop('DHN', 'Dhanbad Jn', 86.43, 23.8, 1191, '3', 798),
      stop('HWH', 'Howrah Jn', 88.34, 22.58, 1451, '9', 1025),
    ],
    route: [],
    formation: 'ENG EOG H1 A1 A2 A3 A4 A5 PC B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 EOG'.split(' '),
    position: null,
    punctuality: {
      averageDelayMinutes: 18,
      onTimePercent: 64,
      stationDelays: [0, 6, 9, 12, 15, 17, 18],
      recentDelays: [14, 42, 0, 9, 27, 3, 18],
    },
  },
  {
    number: '12628',
    name: 'Karnataka Express',
    departsInMinutes: 9 * DAY + 22 * HOUR,
    stops: [
      stop('NDLS', 'New Delhi', 77.22, 28.64, 0, '5', 0),
      stop('AGC', 'Agra Cantt', 78.0, 27.18, 195, '2', 173),
      stop('VGLJ', 'Jhansi', 78.57, 25.45, 410, '4', 365),
      stop('BPL', 'Bhopal Jn', 77.41, 23.27, 701, '1', 620),
      stop('BSL', 'Bhusaval Jn', 75.79, 21.05, 1100, '6', 975),
      stop('SUR', 'Solapur', 75.9, 17.66, 1667, '1', 1615),
      stop('SBC', 'KSR Bengaluru', 77.57, 12.98, 2392, '8', 2480),
    ],
    route: [],
    formation: 'ENG SLR GS GS S1 S2 S3 S4 S5 S6 S7 S8 PC B1 B2 B3 B4 B5 A1 A2 H1 GS SLR'.split(' '),
    position: null,
    punctuality: {
      averageDelayMinutes: 41,
      onTimePercent: 48,
      stationDelays: [0, 8, 15, 22, 30, 38, 41],
      recentDelays: [65, 20, 48, 12, 90, 35, 17],
    },
  },
];

export interface SamplePassenger {
  bookingStatus: string;
  currentStatus: string;
  coach: string | null;
  berth: number | null;
  berthType: string | null;
}

export interface SamplePnr {
  pnr: string;
  trainNumber: string;
  classCode: string;
  chartPrepared: boolean;
  fare: number;
  passengers: SamplePassenger[];
  /** Only set for tickets that are not fully confirmed. */
  confirmationChance: number | null;
}

export const SAMPLE_PNRS: readonly SamplePnr[] = [
  {
    pnr: '8524631907',
    trainNumber: '12951',
    classCode: '3A',
    chartPrepared: true,
    fare: 3085,
    passengers: [{ bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'B4', berth: 23, berthType: 'Side Lower' }],
    confirmationChance: null,
  },
  {
    pnr: '6312084475',
    trainNumber: '12302',
    classCode: '2A',
    chartPrepared: false,
    fare: 4190,
    passengers: [
      { bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'A2', berth: 15, berthType: 'Lower' },
      { bookingStatus: 'CNF', currentStatus: 'CNF', coach: 'A2', berth: 16, berthType: 'Upper' },
    ],
    confirmationChance: null,
  },
  {
    pnr: '2457719036',
    trainNumber: '12628',
    classCode: '3A',
    chartPrepared: false,
    fare: 2385,
    passengers: [
      { bookingStatus: 'WL 14', currentStatus: 'WL 12', coach: null, berth: null, berthType: null },
      { bookingStatus: 'WL 15', currentStatus: 'WL 13', coach: null, berth: null, berthType: null },
    ],
    confirmationChance: 0.82,
  },
];

export interface SampleBoardCall {
  trainNumber: string;
  trainName: string;
  origin: string;
  destination: string;
  /** Scheduled time relative to now, in minutes. */
  inMinutes: number;
  delayMinutes: number;
  platform: string | null;
  state: 'upcoming' | 'at_station' | 'departed' | 'cancelled';
}

const call = (
  trainNumber: string,
  trainName: string,
  origin: string,
  destination: string,
  inMinutes: number,
  delayMinutes: number,
  platform: string | null,
  state: SampleBoardCall['state'] = 'upcoming',
): SampleBoardCall => ({ trainNumber, trainName, origin, destination, inMinutes, delayMinutes, platform, state });

/** Trains starting from (departures) and ending at (arrivals) each sample station. */
export const SAMPLE_BOARDS: Readonly<Record<string, { departures: SampleBoardCall[]; arrivals: SampleBoardCall[] }>> = {
  NDLS: {
    departures: [
      call('12952', 'Mumbai Rajdhani', 'NDLS', 'MMCT', 6, 0, '3', 'at_station'),
      call('12302', 'Howrah Rajdhani', 'NDLS', 'HWH', 24, 0, '9'),
      call('12628', 'Karnataka Express', 'NDLS', 'SBC', 47, 25, '5'),
      call('22436', 'Varanasi Vande Bharat', 'NDLS', 'BSB', 75, 0, '16'),
      call('12622', 'Tamil Nadu Express', 'NDLS', 'MAS', 110, 0, null, 'cancelled'),
      call('12724', 'Telangana Express', 'NDLS', 'HYB', 165, 10, '7'),
    ],
    arrivals: [
      call('12301', 'Howrah Rajdhani', 'HWH', 'NDLS', -15, 5, '9', 'at_station'),
      call('12627', 'Karnataka Express', 'SBC', 'NDLS', 12, 35, '5'),
      call('22209', 'Mumbai New Delhi Duronto', 'MMCT', 'NDLS', 40, 0, '2'),
      call('12381', 'Poorva Express', 'HWH', 'NDLS', 85, 55, '12'),
      call('12621', 'Tamil Nadu Express', 'MAS', 'NDLS', 130, 0, '6'),
      call('22435', 'Varanasi Vande Bharat', 'BSB', 'NDLS', 190, 0, null, 'cancelled'),
    ],
  },
  MMCT: {
    departures: [
      call('12953', 'August Kranti Rajdhani', 'MMCT', 'NZM', 9, 0, '4', 'at_station'),
      call('12009', 'Mumbai Ahmedabad Shatabdi', 'MMCT', 'ADI', 28, 0, '2'),
      call('12903', 'Golden Temple Mail', 'MMCT', 'ASR', 55, 15, '5'),
      call('12925', 'Paschim Express', 'MMCT', 'ASR', 90, 0, '3'),
      call('22209', 'Mumbai New Delhi Duronto', 'MMCT', 'NDLS', 140, 0, null, 'cancelled'),
      call('12955', 'Jaipur Superfast', 'MMCT', 'JP', 200, 0, '1'),
    ],
    arrivals: [
      call('12952', 'Mumbai Rajdhani', 'NDLS', 'MMCT', -20, 0, '5', 'at_station'),
      call('12010', 'Ahmedabad Mumbai Shatabdi', 'ADI', 'MMCT', 15, 0, '2'),
      call('12904', 'Golden Temple Mail', 'ASR', 'MMCT', 45, 40, '4'),
      call('22210', 'New Delhi Mumbai Duronto', 'NDLS', 'MMCT', 100, 0, null, 'cancelled'),
      call('12956', 'Jaipur Mumbai Superfast', 'JP', 'MMCT', 170, 12, '1'),
    ],
  },
};

export interface SampleConnection {
  number: string;
  name: string;
  /** Departure clock time at the `from` station, `HH:MM` IST. */
  departs: string;
  durationMinutes: number;
  averageDelayMinutes: number;
  classes: ClassAvailability[];
}

const cls = (code: string, status: string, fare: number): ClassAvailability => ({ code, status, fare });

const connection = (
  number: string,
  name: string,
  departs: string,
  durationMinutes: number,
  averageDelayMinutes: number,
  classes: ClassAvailability[],
): SampleConnection => ({ number, name, departs, durationMinutes, averageDelayMinutes, classes });

/** Keyed by `FROM-TO`. */
export const SAMPLE_CONNECTIONS: Readonly<Record<string, SampleConnection[]>> = {
  'MMCT-NDLS': [
    connection('12951', 'Mumbai Rajdhani', '17:00', 932, 12, [cls('3A', 'AVL 36', 3085), cls('2A', 'AVL 9', 4250), cls('1A', 'AVL 2', 5285)]),
    connection('12953', 'August Kranti Rajdhani', '17:10', 1000, 9, [cls('3A', 'AVL 18', 3050), cls('2A', 'RAC 4', 4205), cls('1A', 'AVL 1', 5230)]),
    connection('12903', 'Golden Temple Mail', '18:45', 1310, 22, [cls('SL', 'WL 34', 755), cls('3A', 'AVL 7', 1975), cls('2A', 'WL 3', 2820)]),
    connection('22209', 'Mumbai New Delhi Duronto', '23:10', 1005, 14, [cls('3A', 'RAC 12', 2905), cls('2A', 'AVL 5', 4010)]),
  ],
  'NDLS-MMCT': [
    connection('12904', 'Golden Temple Mail', '07:20', 1335, 26, [cls('SL', 'AVL 61', 755), cls('3A', 'AVL 14', 1975), cls('2A', 'RAC 2', 2820)]),
    connection('12952', 'Mumbai Rajdhani', '16:55', 940, 4, [cls('3A', 'AVL 42', 3085), cls('2A', 'AVL 11', 4250), cls('1A', 'AVL 3', 5285)]),
    connection('12954', 'August Kranti Rajdhani', '17:15', 1005, 8, [cls('3A', 'WL 6', 3050), cls('2A', 'AVL 8', 4205), cls('1A', 'AVL 2', 5230)]),
    connection('22210', 'New Delhi Mumbai Duronto', '22:30', 1010, 11, [cls('3A', 'AVL 27', 2905), cls('2A', 'AVL 13', 4010)]),
  ],
  'NDLS-HWH': [
    connection('12274', 'New Delhi Howrah Duronto', '12:40', 1040, 21, [cls('3A', 'AVL 22', 2760), cls('2A', 'AVL 6', 3880)]),
    connection('12302', 'Howrah Rajdhani', '16:50', 1025, 18, [cls('3A', 'AVL 31', 2985), cls('2A', 'AVL 12', 4190), cls('1A', 'AVL 4', 5020)]),
    connection('12306', 'Howrah Rajdhani (via Patna)', '17:00', 1190, 24, [cls('3A', 'RAC 8', 3040), cls('2A', 'AVL 3', 4255), cls('1A', 'WL 1', 5105)]),
    connection('12382', 'Poorva Express', '17:40', 1440, 47, [cls('SL', 'WL 52', 705), cls('3A', 'WL 11', 1860), cls('2A', 'AVL 2', 2665)]),
  ],
  'HWH-NDLS': [
    connection('12381', 'Poorva Express', '08:00', 1445, 52, [cls('SL', 'WL 40', 705), cls('3A', 'AVL 5', 1860), cls('2A', 'RAC 1', 2665)]),
    connection('12273', 'Howrah New Delhi Duronto', '08:35', 1045, 19, [cls('3A', 'AVL 16', 2760), cls('2A', 'AVL 4', 3880)]),
    connection('12305', 'Howrah Rajdhani (via Patna)', '14:05', 1195, 27, [cls('3A', 'AVL 20', 3040), cls('2A', 'AVL 7', 4255), cls('1A', 'AVL 1', 5105)]),
    connection('12301', 'Howrah Rajdhani', '16:50', 1030, 16, [cls('3A', 'AVL 28', 2985), cls('2A', 'AVL 10', 4190), cls('1A', 'AVL 2', 5020)]),
  ],
};

export const SAMPLE_DISRUPTIONS: readonly { trainNumber: string; title: string; detail: string }[] = [
  {
    trainNumber: '12628',
    title: 'Diverted',
    detail: 'Running on a diverted route between Bhopal Jn and Bhusaval Jn because of track work. Expect about 40 minutes extra.',
  },
];

export const stationOf = (s: SampleStop): StationRef => ({ code: s.code, name: s.name });
