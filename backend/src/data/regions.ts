/**
 * Which part of India a station is in, for the station delay board
 * (`GET /v1/stations/stats`). No provider gives a station's state, so:
 *
 * 1. A table of major junctions and terminals, by the state they are in:
 *    north = Delhi, Punjab, Haryana, Himachal, J&K, Uttarakhand, Uttar Pradesh,
 *    Chandigarh and Rajasthan; west = Gujarat, Maharashtra and Goa (Nagpur
 *    excepted, see central); central = Madhya Pradesh, Chhattisgarh and Nagpur;
 *    east = Bihar, Jharkhand, West Bengal and Odisha; northeast = Assam and the
 *    states beyond; south = Telangana, Andhra Pradesh, Karnataka, Tamil Nadu,
 *    Kerala and Puducherry.
 * 2. Otherwise a rough rule on the station's coordinates (`regionFromCoordinates`),
 *    which follows state borders only approximately.
 * 3. Without coordinates either, the region is unknown (`null`).
 */
import type { StationRegion } from '../domain/contract.js';
import { directoryStation } from './directory.js';

const TABLE: Record<StationRegion, readonly string[]> = {
  north: [
    'NDLS', 'DLI', 'NZM', 'ANVT', 'DEE', 'DSJ', 'GZB', 'CNB', 'LKO', 'LJN', 'PRYJ', 'BSB', 'BSBS', 'DDU', 'AGC', 'AF', 'MTJ',
    'VGLJ', 'JHS', 'CDG', 'UMB', 'LDH', 'JUC', 'ASR', 'JAT', 'SVDK', 'PTK', 'DDN', 'HW', 'MB', 'BE', 'GKP', 'JP', 'AII',
    'JU', 'BKN', 'KOTA', 'UDZ', 'ABR', 'BTI', 'SRE', 'MTC', 'AY', 'ETW', 'TDL', 'KGM', 'GD', 'SPN', 'RBL', 'ALJN', 'KSG',
    'SGNR', 'HSR', 'RE', 'PNP', 'SNP', 'KKDE', 'SWM', 'AWR', 'BTE', 'MJ',
  ],
  west: [
    'MMCT', 'CSMT', 'LTT', 'BDTS', 'DR', 'DDR', 'BVI', 'KYN', 'TNA', 'PNVL', 'ST', 'UDN', 'BRC', 'ADI', 'SBIB', 'RJT', 'JAM',
    'BVC', 'VAPI', 'BL', 'ANND', 'NAD', 'GIMB', 'PBR', 'VRL', 'PUNE', 'NK', 'MMR', 'BSL', 'JL', 'AK', 'BD', 'AMI', 'WR', 'MAO',
    'KRMI', 'THVM', 'RN', 'SUR', 'KOP', 'DD', 'AWB', 'MRJ', 'SNSI', 'KWV', 'PRLI', 'NED', 'LUR', 'ANG',
  ],
  central: [
    'BPL', 'RKMP', 'HBJ', 'ET', 'JBP', 'KTE', 'STA', 'REWA', 'GWL', 'BINA', 'RTM', 'UJN', 'INDB', 'NGP', 'R', 'BSP', 'DURG',
    'KNW', 'DMO', 'SHDL', 'APR', 'PND', 'CWA', 'GUNA',
  ],
  east: [
    'HWH', 'SDAH', 'KOAA', 'SHM', 'SRC', 'KGP', 'ASN', 'DGR', 'BWN', 'NJP', 'SGUJ', 'MLDT', 'PNBE', 'PPTA', 'RJPB', 'DNR',
    'GAYA', 'DHN', 'RNC', 'HTE', 'TATA', 'BBS', 'CTC', 'PURI', 'BAM', 'SBP', 'BKSC', 'MFP', 'DBG', 'BGP', 'KIUL', 'JAJ',
    'HJP', 'SPJ', 'BJU', 'KIR', 'ARA', 'BXR', 'JSME', 'BLS', 'BHC', 'KUR', 'ROU', 'JSG', 'COB', 'APDJ', 'RXL', 'SV', 'CPR',
  ],
  northeast: ['GHY', 'KYQ', 'DBRG', 'DBRT', 'LMG', 'SCL', 'AGTL', 'DMV', 'RNY', 'NBQ', 'TSK', 'NTSK', 'JTTN', 'FKG', 'MXN', 'HJI', 'KXJ'],
  south: [
    'SBC', 'YPR', 'SMVB', 'BNC', 'KJM', 'MYS', 'UBL', 'MAQ', 'MAJN', 'DVG', 'BAY', 'MAS', 'MS', 'TBM', 'PER', 'KPD', 'JTJ',
    'AJJ', 'SA', 'ED', 'CBE', 'TPJ', 'MDU', 'TEN', 'CAPE', 'NCJ', 'TVC', 'KCVL', 'QLN', 'KTYM', 'ERS', 'ERN', 'AWY', 'TCR',
    'SRR', 'PGT', 'CLT', 'CAN', 'SC', 'HYB', 'KCG', 'LPI', 'BZA', 'VSKP', 'GNT', 'TPTY', 'RU', 'NLR', 'OGL', 'RJY', 'KZJ',
    'WL', 'GTL', 'DMM', 'KRNT', 'PDY', 'VM', 'TJ', 'RMM', 'CGL', 'KIK', 'TUP', 'DG', 'NDL', 'KMU',
  ],
};

const BY_CODE: ReadonlyMap<string, StationRegion> = new Map(
  (Object.entries(TABLE) as Array<[StationRegion, readonly string[]]>).flatMap(([region, codes]) =>
    codes.map((code) => [code, region] as const),
  ),
);

/** The region from the table above, or `null` for a station not in it. */
export function knownRegion(code: string): StationRegion | null {
  return BY_CODE.get(code.toUpperCase()) ?? null;
}

/**
 * A rough region from coordinates, used for stations not in the table:
 * - east of 89.7°E: northeast (Siliguri, at 88.4°E, stays east);
 * - east of 84°E and north of 19°N: east (Odisha, Bengal, Bihar, Jharkhand);
 * - south of 15.8°N, or south of 19.5°N and east of 76.8°E: south;
 * - north of 26°N, or north of 24.5°N and west of 77°E (Rajasthan), or north
 *   of 25.2°N and east of 78°E (Uttar Pradesh): north;
 * - west of 77°E: west (Gujarat, Maharashtra);
 * - anything else: central.
 * It misplaces stations near state borders; the table covers the big ones.
 */
export function regionFromCoordinates(lat: number, lon: number): StationRegion {
  if (lon >= 89.7) return 'northeast';
  if (lon >= 84 && lat >= 19) return 'east';
  if (lat < 15.8 || (lat < 19.5 && lon >= 76.8)) return 'south';
  if (lat >= 26 || (lat >= 24.5 && lon < 77) || (lat >= 25.2 && lon >= 78)) return 'north';
  if (lon < 77) return 'west';
  return 'central';
}

/**
 * The table first, then the coordinates given, then the station directory's;
 * `null` when none of them places the station.
 */
export function regionOf(code: string, lat: number | null, lon: number | null): StationRegion | null {
  const known = knownRegion(code);
  if (known) return known;
  if (lat !== null && lon !== null) return regionFromCoordinates(lat, lon);
  const station = directoryStation(code);
  return station && station.lat !== null && station.lon !== null ? regionFromCoordinates(station.lat, station.lon) : null;
}
