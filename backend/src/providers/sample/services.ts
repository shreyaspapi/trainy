/**
 * Simple generated timetables for every other train the sample data names
 * (on a station board, in a "trains between" list or in the search
 * directory), so that each of them can be opened and followed.
 *
 * Unlike the three hand-written trains in `data.ts`, these run on a fixed
 * clock time every day. The provider shows the run that is on the way right
 * now, or else the next one to leave.
 */
import type { SampleStop, SampleTrain } from './data.js';
import { SAMPLE_CONNECTIONS } from './data.js';

/** `[name, lon, lat]` of the stations the generated trains call at. */
const PLACES: Readonly<Record<string, readonly [string, number, number]>> = {
  NDLS: ['New Delhi', 77.22, 28.64],
  NZM: ['Hazrat Nizamuddin', 77.25, 28.59],
  MMCT: ['Mumbai Central', 72.82, 18.97],
  HWH: ['Howrah Jn', 88.34, 22.58],
  SDAH: ['Sealdah', 88.37, 22.57],
  SBC: ['KSR Bengaluru', 77.57, 12.98],
  MAS: ['MGR Chennai Central', 80.27, 13.08],
  HYB: ['Hyderabad Deccan', 78.47, 17.39],
  SC: ['Secunderabad Jn', 78.5, 17.43],
  BSB: ['Varanasi Jn', 82.99, 25.33],
  ADI: ['Ahmedabad Jn', 72.6, 23.03],
  ASR: ['Amritsar Jn', 74.87, 31.63],
  JP: ['Jaipur Jn', 75.79, 26.92],
  BPL: ['Bhopal Jn', 77.41, 23.27],
  TVC: ['Thiruvananthapuram Central', 76.95, 8.49],
  DBRG: ['Dibrugarh', 94.91, 27.48],
  ST: ['Surat', 72.84, 21.21],
  BRC: ['Vadodara Jn', 73.18, 22.31],
  RTM: ['Ratlam Jn', 75.04, 23.33],
  KOTA: ['Kota Jn', 75.85, 25.18],
  CNB: ['Kanpur Central', 80.35, 26.45],
  PRYJ: ['Prayagraj Jn', 81.83, 25.44],
  DDU: ['Pt. DD Upadhyaya Jn', 83.12, 25.28],
  PNBE: ['Patna Jn', 85.14, 25.6],
  GAYA: ['Gaya Jn', 85.0, 24.8],
  DHN: ['Dhanbad Jn', 86.43, 23.8],
  AGC: ['Agra Cantt', 78.0, 27.18],
  VGLJ: ['Jhansi', 78.57, 25.45],
  NGP: ['Nagpur Jn', 79.08, 21.15],
  BZA: ['Vijayawada Jn', 80.62, 16.52],
  BSL: ['Bhusaval Jn', 75.79, 21.05],
  SUR: ['Solapur', 75.9, 17.66],
  UMB: ['Ambala Cantt', 76.84, 30.38],
  GHY: ['Guwahati', 91.75, 26.18],
  ERS: ['Ernakulam Jn', 76.28, 9.97],
  MAO: ['Madgaon', 73.97, 15.27],
};

interface SampleService {
  number: string;
  name: string;
  /** Station codes in calling order, origin first. */
  stops: string[];
  /** Departure from the origin, `HH:MM` IST, every day. */
  departs: string;
  durationMinutes: number;
}

const service = (number: string, name: string, departs: string, durationMinutes: number, stops: string): SampleService => ({
  number,
  name,
  stops: stops.split(' '),
  departs,
  durationMinutes,
});

const SERVICES: readonly SampleService[] = [
  service('12952', 'Mumbai Rajdhani', '16:55', 940, 'NDLS KOTA RTM BRC ST MMCT'),
  service('12953', 'August Kranti Rajdhani', '17:10', 1000, 'MMCT ST BRC RTM KOTA NZM'),
  service('12954', 'August Kranti Rajdhani', '17:15', 1005, 'NZM KOTA RTM BRC ST MMCT'),
  service('12903', 'Golden Temple Mail', '18:45', 1900, 'MMCT BRC KOTA NDLS UMB ASR'),
  service('12904', 'Golden Temple Mail', '21:30', 1915, 'ASR UMB NDLS KOTA BRC MMCT'),
  service('12925', 'Paschim Express', '11:25', 1870, 'MMCT BRC KOTA NDLS UMB ASR'),
  service('22209', 'Mumbai New Delhi Duronto', '23:10', 1005, 'MMCT BRC KOTA NDLS'),
  service('22210', 'New Delhi Mumbai Duronto', '22:30', 1010, 'NDLS KOTA BRC MMCT'),
  service('12009', 'Mumbai Ahmedabad Shatabdi', '06:20', 385, 'MMCT ST BRC ADI'),
  service('12010', 'Ahmedabad Mumbai Shatabdi', '15:10', 390, 'ADI BRC ST MMCT'),
  service('12955', 'Jaipur Superfast', '19:05', 990, 'MMCT BRC RTM KOTA JP'),
  service('12956', 'Jaipur Mumbai Superfast', '14:10', 985, 'JP KOTA RTM BRC MMCT'),
  service('12301', 'Howrah Rajdhani', '16:50', 1030, 'HWH DHN GAYA DDU PRYJ CNB NDLS'),
  service('12305', 'Howrah Rajdhani (via Patna)', '14:05', 1195, 'HWH PNBE DDU PRYJ CNB NDLS'),
  service('12306', 'Howrah Rajdhani (via Patna)', '17:00', 1190, 'NDLS CNB PRYJ DDU PNBE HWH'),
  service('12273', 'Howrah New Delhi Duronto', '08:35', 1045, 'HWH DHN DDU CNB NDLS'),
  service('12274', 'New Delhi Howrah Duronto', '12:40', 1040, 'NDLS CNB DDU DHN HWH'),
  service('12381', 'Poorva Express', '08:00', 1445, 'HWH DHN GAYA DDU PRYJ CNB NDLS'),
  service('12382', 'Poorva Express', '17:40', 1440, 'NDLS CNB PRYJ DDU GAYA DHN HWH'),
  service('12259', 'Sealdah Duronto', '18:30', 1075, 'SDAH DHN DDU CNB NDLS'),
  service('12627', 'Karnataka Express', '19:20', 2400, 'SBC SUR BSL BPL VGLJ AGC NDLS'),
  service('12621', 'Tamil Nadu Express', '22:00', 1990, 'MAS BZA NGP BPL VGLJ AGC NDLS'),
  service('12622', 'Tamil Nadu Express', '21:05', 1985, 'NDLS AGC VGLJ BPL NGP BZA MAS'),
  service('12723', 'Telangana Express', '06:00', 1560, 'HYB NGP BPL VGLJ AGC NDLS'),
  service('12724', 'Telangana Express', '16:00', 1555, 'NDLS AGC VGLJ BPL NGP HYB'),
  service('12213', 'Delhi Sarai Rohilla Duronto', '23:40', 1900, 'SBC SC NGP BPL NDLS'),
  service('22435', 'Varanasi Vande Bharat', '15:00', 480, 'BSB PRYJ CNB NDLS'),
  service('22436', 'Varanasi Vande Bharat', '06:00', 480, 'NDLS CNB PRYJ BSB'),
  service('12001', 'Bhopal Shatabdi', '15:15', 515, 'BPL VGLJ AGC NDLS'),
  service('12002', 'Bhopal Shatabdi', '06:00', 505, 'NDLS AGC VGLJ BPL'),
  service('12423', 'Dibrugarh Rajdhani', '20:55', 2260, 'DBRG GHY PNBE DDU CNB NDLS'),
  service('12431', 'Trivandrum Rajdhani', '19:15', 2520, 'TVC ERS MAO BRC KOTA NZM'),
];

const FORMATIONS: readonly (readonly [pattern: RegExp, coaches: string])[] = [
  [/vande bharat/i, 'DTC C1 C2 C3 C4 C5 C6 E1 E2 C7 C8 C9 C10 C11 C12 DTC'],
  [/shatabdi/i, 'ENG EOG E1 E2 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 EOG'],
  [/rajdhani|duronto/i, 'ENG EOG H1 A1 A2 A3 A4 A5 PC B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 EOG'],
  [/./, 'ENG SLR GS GS S1 S2 S3 S4 S5 S6 S7 S8 PC B1 B2 B3 B4 A1 A2 H1 GS SLR'],
];

/** A small stable number from a string, so generated details never change between requests. */
function seedOf(text: string): number {
  let seed = 7;
  for (const char of text) seed = (seed * 31 + char.charCodeAt(0)) % 100_003;
  return seed;
}

/** Great-circle distance in kilometres. */
function distanceKm(a: readonly [number, number], b: readonly [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function averageDelayOf(number: string): number {
  for (const list of Object.values(SAMPLE_CONNECTIONS)) {
    const match = list.find((connection) => connection.number === number);
    if (match) return match.averageDelayMinutes;
  }
  return 4 + (seedOf(number) % 30);
}

function build(item: SampleService): SampleTrain {
  const places = item.stops.map((code) => {
    const place = PLACES[code];
    if (!place) throw new Error(`Sample service ${item.number} calls at unknown station ${code}`);
    return { code, name: place[0], point: [place[1], place[2]] as const };
  });

  // Track distance is taken as 20% more than the straight line, and time is
  // spread over the stops in proportion to distance.
  const along: number[] = [0];
  for (let i = 1; i < places.length; i += 1) {
    along.push(along[i - 1]! + distanceKm(places[i - 1]!.point, places[i]!.point) * 1.2);
  }
  const total = along[along.length - 1]!;
  const stops: SampleStop[] = places.map((place, index) => ({
    code: place.code,
    name: place.name,
    lon: place.point[0],
    lat: place.point[1],
    km: Math.round(along[index]!),
    platform: String(1 + (seedOf(item.number + place.code) % 8)),
    minutes: index === places.length - 1 ? item.durationMinutes : Math.round((along[index]! / total) * item.durationMinutes),
  }));

  const average = averageDelayOf(item.number);
  const seed = seedOf(item.number);
  return {
    number: item.number,
    name: item.name,
    departsInMinutes: 0,
    departsAt: item.departs,
    stops,
    route: [],
    formation: FORMATIONS.find(([pattern]) => pattern.test(item.name))![1].split(' '),
    position: null,
    punctuality: {
      averageDelayMinutes: average,
      onTimePercent: Math.max(35, Math.min(95, 92 - Math.round(average * 1.1))),
      stationDelays: stops.map((_, index) => Math.round((average * index) / (stops.length - 1))),
      // Every third run is on time; the others are late by up to about twice the average.
      recentDelays: Array.from({ length: 7 }, (_, index) => (index % 3 === 1 ? 0 : (seed * (index + 3)) % (average * 2 + 1))),
    },
  };
}

/** The generated trains, ready to be served like the hand-written ones. */
export const SERVICE_TRAINS: readonly SampleTrain[] = SERVICES.map(build);
