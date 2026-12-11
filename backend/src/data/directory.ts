/**
 * The station and train directory. `STATIONS` and `TRAINS` are a short
 * curated list that the sample provider searches. The full station directory
 * (about 8,700 active stations, most with coordinates, from `stations.generated.ts`) puts
 * a name and a position on a bare station code without asking a provider.
 */
import type { StationRef, TrainSummary } from '../domain/contract.js';
import { STATION_ROWS } from './stations.generated.js';

export const STATIONS: readonly StationRef[] = [
  { code: 'NDLS', name: 'New Delhi' },
  { code: 'DLI', name: 'Old Delhi Jn' },
  { code: 'NZM', name: 'Hazrat Nizamuddin' },
  { code: 'ANVT', name: 'Anand Vihar Terminal' },
  { code: 'MMCT', name: 'Mumbai Central' },
  { code: 'CSMT', name: 'Chhatrapati Shivaji Maharaj Terminus' },
  { code: 'LTT', name: 'Lokmanya Tilak Terminus' },
  { code: 'BDTS', name: 'Bandra Terminus' },
  { code: 'DR', name: 'Dadar' },
  { code: 'BVI', name: 'Borivali' },
  { code: 'ST', name: 'Surat' },
  { code: 'BRC', name: 'Vadodara Jn' },
  { code: 'ADI', name: 'Ahmedabad Jn' },
  { code: 'RTM', name: 'Ratlam Jn' },
  { code: 'KOTA', name: 'Kota Jn' },
  { code: 'JP', name: 'Jaipur Jn' },
  { code: 'AGC', name: 'Agra Cantt' },
  { code: 'VGLJ', name: 'Jhansi' },
  { code: 'BPL', name: 'Bhopal Jn' },
  { code: 'BSL', name: 'Bhusaval Jn' },
  { code: 'NGP', name: 'Nagpur Jn' },
  { code: 'PUNE', name: 'Pune Jn' },
  { code: 'SUR', name: 'Solapur' },
  { code: 'SBC', name: 'KSR Bengaluru' },
  { code: 'MAS', name: 'MGR Chennai Central' },
  { code: 'SC', name: 'Secunderabad Jn' },
  { code: 'HYB', name: 'Hyderabad Deccan' },
  { code: 'TVC', name: 'Thiruvananthapuram Central' },
  { code: 'ERS', name: 'Ernakulam Jn' },
  { code: 'CNB', name: 'Kanpur Central' },
  { code: 'LKO', name: 'Lucknow Charbagh' },
  { code: 'PRYJ', name: 'Prayagraj Jn' },
  { code: 'BSB', name: 'Varanasi Jn' },
  { code: 'DDU', name: 'Pt. DD Upadhyaya Jn' },
  { code: 'PNBE', name: 'Patna Jn' },
  { code: 'GAYA', name: 'Gaya Jn' },
  { code: 'DHN', name: 'Dhanbad Jn' },
  { code: 'HWH', name: 'Howrah Jn' },
  { code: 'SDAH', name: 'Sealdah' },
  { code: 'GHY', name: 'Guwahati' },
  { code: 'BBS', name: 'Bhubaneswar' },
  { code: 'CDG', name: 'Chandigarh' },
  { code: 'ASR', name: 'Amritsar Jn' },
  { code: 'JAT', name: 'Jammu Tawi' },
  { code: 'SVDK', name: 'Shri Mata Vaishno Devi Katra' },
];

export const TRAINS: readonly TrainSummary[] = [
  { number: '12951', name: 'Mumbai Rajdhani' },
  { number: '12952', name: 'Mumbai Rajdhani' },
  { number: '12953', name: 'August Kranti Rajdhani' },
  { number: '12954', name: 'August Kranti Rajdhani' },
  { number: '12301', name: 'Howrah Rajdhani' },
  { number: '12302', name: 'Howrah Rajdhani' },
  { number: '12305', name: 'Howrah Rajdhani (via Patna)' },
  { number: '12306', name: 'Howrah Rajdhani (via Patna)' },
  { number: '12627', name: 'Karnataka Express' },
  { number: '12628', name: 'Karnataka Express' },
  { number: '12001', name: 'Bhopal Shatabdi' },
  { number: '12002', name: 'Bhopal Shatabdi' },
  { number: '12009', name: 'Mumbai Ahmedabad Shatabdi' },
  { number: '12213', name: 'Delhi Sarai Rohilla Duronto' },
  { number: '12259', name: 'Sealdah Duronto' },
  { number: '12273', name: 'Howrah New Delhi Duronto' },
  { number: '12274', name: 'New Delhi Howrah Duronto' },
  { number: '12381', name: 'Poorva Express' },
  { number: '12382', name: 'Poorva Express' },
  { number: '12423', name: 'Dibrugarh Rajdhani' },
  { number: '12431', name: 'Trivandrum Rajdhani' },
  { number: '12621', name: 'Tamil Nadu Express' },
  { number: '12723', name: 'Telangana Express' },
  { number: '12903', name: 'Golden Temple Mail' },
  { number: '12925', name: 'Paschim Express' },
  { number: '22209', name: 'Mumbai New Delhi Duronto' },
  { number: '22210', name: 'New Delhi Mumbai Duronto' },
  { number: '22435', name: 'Varanasi Vande Bharat' },
];

const STATION_NAMES = new Map(STATIONS.map((station) => [station.code, station.name]));

/** A station from the full directory (`stations.generated.ts`). */
export interface DirectoryStation {
  code: string;
  name: string;
  lat: number | null;
  lon: number | null;
  /** A station trains stop at today; false for closed stations, old codes and goods sidings. */
  active: boolean;
}

let directory: ReadonlyMap<string, DirectoryStation> | null = null;

/** Parsed on first use; the curated names above win over the generated ones. */
function fullDirectory(): ReadonlyMap<string, DirectoryStation> {
  if (directory) return directory;
  const map = new Map<string, DirectoryStation>();
  for (const line of STATION_ROWS.split('\n')) {
    const [code, name, lat, lon, active] = line.split('|');
    if (!code || !name) continue;
    const latitude = lat ? Number(lat) : Number.NaN;
    const longitude = lon ? Number(lon) : Number.NaN;
    const located = Number.isFinite(latitude) && Number.isFinite(longitude);
    map.set(code, {
      code,
      name: STATION_NAMES.get(code) ?? name,
      lat: located ? latitude : null,
      lon: located ? longitude : null,
      // Rows without the column (older files) count as active.
      active: active !== '0',
    });
  }
  directory = map;
  return map;
}

/** A station from the full directory, or `null` when the code is unknown. */
export function directoryStation(code: string): DirectoryStation | null {
  return fullDirectory().get(code.trim().toUpperCase()) ?? null;
}

/** Name of a known station, or `null` when the code is not in the directory. */
export function knownStationName(code: string): string | null {
  const upper = code.toUpperCase();
  return STATION_NAMES.get(upper) ?? fullDirectory().get(upper)?.name ?? null;
}

/** A station reference for a bare code: the directory name when known, otherwise the code itself. */
export function stationRefFor(code: string): StationRef {
  const upper = code.toUpperCase();
  return { code: upper, name: knownStationName(upper) ?? upper };
}
