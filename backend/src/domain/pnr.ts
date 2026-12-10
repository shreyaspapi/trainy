/** Pure helpers for PNR data. */

const TEN_DIGITS = /(?<!\d)\d{10}(?!\d)/g;

/** Hides all but the last three digits: `8524631907` becomes `*******907`. */
export function maskPnr(pnr: string): string {
  if (pnr.length <= 3) return '*'.repeat(pnr.length);
  return '*'.repeat(pnr.length - 3) + pnr.slice(-3);
}

/** Masks every standalone 10-digit number in free text (URLs, log lines, error messages). */
export function maskPnrsInText(text: string): string {
  return text.replace(TEN_DIGITS, (match) => maskPnr(match));
}

const CLASS_NAMES: Record<string, string> = {
  '1A': 'AC First Class',
  '2A': 'AC 2 Tier',
  '3A': 'AC 3 Tier',
  '3E': 'AC 3 Economy',
  SL: 'Sleeper',
  CC: 'AC Chair Car',
  EC: 'Executive Chair Car',
  EA: 'Executive Anubhuti',
  EV: 'Vistadome AC',
  FC: 'First Class',
  '2S': 'Second Sitting',
};

/** Display name of a reservation class; falls back to the code itself. */
export function classNameFor(classCode: string): string {
  return CLASS_NAMES[classCode.toUpperCase()] ?? classCode;
}

const BERTH_TYPES: Record<string, string> = {
  LB: 'Lower',
  MB: 'Middle',
  UB: 'Upper',
  SL: 'Side Lower',
  SM: 'Side Middle',
  SU: 'Side Upper',
  WS: 'Window Side',
  CP: 'Coupe',
  CB: 'Cabin',
};

/** Display name of a berth code (`SL` → `Side Lower`); unknown codes pass through, blanks become `null`. */
export function berthTypeName(berthCode: string | null | undefined): string | null {
  const code = berthCode?.trim();
  if (!code) return null;
  return BERTH_TYPES[code.toUpperCase()] ?? code;
}

/**
 * Normalises a reservation status to its short form: `WL/14/GN` → `WL 14`,
 * `CNF/B4/23/GN` → `CNF`, `RAC/5` → `RAC 5`. Statuses without slashes pass through.
 */
export function normaliseTicketStatus(raw: string): string {
  const parts = raw
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  const head = parts[0];
  if (!head) return raw.trim();
  const queue = parts[1];
  if (queue && /^\d+$/.test(queue) && !head.toUpperCase().startsWith('CNF')) return `${head} ${queue}`;
  return head;
}

/** Parses a fare given as a number or a numeric string; `null` when absent or not numeric. */
export function parseFare(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const fare = typeof value === 'number' ? value : Number(value.replace(/[,\s₹]/g, ''));
  return Number.isFinite(fare) && fare >= 0 ? fare : null;
}

/** Clamps a confirmation probability into 0..1; `null` when it is not a number. */
export function clampChance(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value));
}
