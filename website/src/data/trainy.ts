export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://trainy.co.in";

export const APP_STORE_ID = "6845614058";
/** Opens the visitor's own App Store country. */
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;

export type JourneyPhaseId = "before" | "station" | "onboard" | "after";

export interface JourneyPhase {
  id: JourneyPhaseId;
  label: string;
  shortLabel: string;
  leftTop: { eyebrow: string; badge?: string; value: string; sub: string };
  leftBot: { eyebrow: string; value: string; sub: string; bars: [number, number, number] };
  rightTop: { eyebrow: string; value: string; sub: string };
  rightBot: { eyebrow: string; value: string; sub: string; accent?: "blue" | "green" | "white" };
}

export const JOURNEY_PHASES: JourneyPhase[] = [
  {
    id: "before",
    label: "Before you leave",
    shortLabel: "Live Map",
    leftTop: {
      eyebrow: "MUMBAI CENTRAL · 12951",
      badge: "PF 5",
      value: "17:00",
      sub: "Tejas Rajdhani · On time departure",
    },
    leftBot: {
      eyebrow: "ARRIVAL FORECAST",
      value: "57% on time",
      sub: "Avg +14 min over last 14 runs",
      bars: [54, 30, 16],
    },
    rightTop: {
      eyebrow: "YOUR COACH SPOT",
      value: "B4 · Berth 23",
      sub: "Coach 11 of 22 · Lower berth · 3A",
    },
    rightBot: {
      eyebrow: "NEW DELHI · LIVE ETA",
      value: "08:44",
      sub: "Platform 3 · Live on Lock Screen",
      accent: "blue",
    },
  },
  {
    id: "station",
    label: "At the station",
    shortLabel: "Station",
    leftTop: {
      eyebrow: "PLATFORM CONFIRMED",
      badge: "PF 5",
      value: "18m to go",
      sub: "12951 Tejas Rajdhani · Entry Gate 2",
    },
    leftBot: {
      eyebrow: "WHERE TO STAND",
      value: "Coach 11 / 22",
      sub: "Mid-platform · Beside footbridge B",
      bars: [72, 18, 10],
    },
    rightTop: {
      eyebrow: "CHART PREPARED",
      value: "CNF · B4 23",
      sub: "PNR 852 463 1907 · Lower berth",
    },
    rightBot: {
      eyebrow: "INBOUND RAKE",
      value: "At platform",
      sub: "Boarding open · Doors on left",
      accent: "green",
    },
  },
  {
    id: "onboard",
    label: "On board",
    shortLabel: "On Board",
    leftTop: {
      eyebrow: "LIVE POSITION",
      badge: "128 km/h",
      value: "Near Godhra",
      sub: "Next halt Ratlam Jn · 00:25",
    },
    leftBot: {
      eyebrow: "ROUTE PROGRESS",
      value: "64% complete",
      sub: "886 km covered · 498 km to NDLS",
      bars: [64, 24, 12],
    },
    rightTop: {
      eyebrow: "FAMILY SHARED",
      value: "Maa watching",
      sub: "Auto-alert set for Kota Jn & NDLS",
    },
    rightBot: {
      eyebrow: "NEW DELHI · PF 3",
      value: "08:32",
      sub: "Running on time · 10h 22m left",
      accent: "blue",
    },
  },
  {
    id: "after",
    label: "After arrival",
    shortLabel: "Passport",
    leftTop: {
      eyebrow: "JOURNEY STAMPED",
      badge: "26th",
      value: "MMCT → NDLS",
      sub: "Arrived 4 min early · Platform 3",
    },
    leftBot: {
      eyebrow: "2026 PASSPORT",
      value: "18,420 km",
      sub: "11d 4h on Indian Railways",
      bars: [76, 16, 8],
    },
    rightTop: {
      eyebrow: "MOST RIDDEN",
      value: "Tejas Rajdhani",
      sub: "14 journeys · Favourite coach B4",
    },
    rightBot: {
      eyebrow: "TIME SAVED",
      value: "04 hrs",
      sub: "Beat 7 platform changes this year",
      accent: "green",
    },
  },
];

export const CREDIBILITY_ITEMS = [
  { stat: "7,300+", desc: "Indian Railways stations tracked" },
  { stat: "10-Digit PNR", desc: "Instant coach, berth & chart sync" },
  { stat: "Platform First", desc: "Real numbers, not guesswork" },
  { stat: "Zero Account", desc: "Your trips stay on your iPhone" },
];

export const STATION_ROWS: Array<Array<{ code: string; status: "good" | "warn" | "bad" }>> = [
  [
    { code: "MMCT", status: "good" },
    { code: "NDLS", status: "good" },
    { code: "HWH", status: "warn" },
    { code: "SBC", status: "good" },
    { code: "CSMT", status: "warn" },
    { code: "MAS", status: "good" },
    { code: "ADI", status: "good" },
    { code: "JP", status: "good" },
    { code: "NZM", status: "good" },
  ],
  [
    { code: "PUNE", status: "good" },
    { code: "LKO", status: "warn" },
    { code: "BPL", status: "good" },
    { code: "KOTA", status: "good" },
    { code: "CNB", status: "bad" },
    { code: "NGP", status: "good" },
    { code: "PNBE", status: "warn" },
    { code: "RTM", status: "good" },
    { code: "BZA", status: "good" },
  ],
  [
    { code: "ST", status: "good" },
    { code: "BRC", status: "good" },
    { code: "JHS", status: "warn" },
    { code: "AGC", status: "good" },
    { code: "VSKP", status: "good" },
    { code: "SC", status: "good" },
    { code: "ERS", status: "good" },
    { code: "GHY", status: "warn" },
    { code: "CBE", status: "good" },
  ],
];

export const PRICING_PLANS = [
  {
    id: "journey",
    name: "Journey Pass",
    price: "₹49",
    numericPrice: 49,
    per: "/ one train",
    desc: "Full Pro alerts, coach spot, and Live Activity for a single journey from booking to arrival.",
    featured: false,
  },
  {
    id: "season",
    name: "Season Ticket",
    price: "₹999",
    numericPrice: 999,
    per: "/ year",
    badge: "BEST VALUE",
    desc: "About ₹83 a month. Every train, platform alert, delay forecast, and full Passport all year.",
    featured: true,
  },
  {
    id: "lifetime",
    name: "Lifetime",
    price: "₹2,999",
    numericPrice: 2999,
    per: "/ once",
    desc: "Pay once and keep Trainy Pro for every journey ahead. No renewals.",
    featured: false,
  },
];

export const FAQS = [
  {
    q: "Where does Trainy’s information come from?",
    a: "From railway data services that report live running status, platforms, coach positions, and PNR status. Trainy brings it together cleanly and shows when it was last updated, because Indian Railways can adjust platforms and timings at short notice.",
  },
  {
    q: "Is Trainy part of IRCTC or Indian Railways?",
    a: "No. Trainy is an independent iPhone app crafted for Indian Railways passengers and is not affiliated with IRCTC, CRIS, or Indian Railways.",
  },
  {
    q: "What happens to my trips and PNRs?",
    a: "Trainy is private by default and requires zero account signup. Your trips, PNR history, and Trainy Passport stay on your iPhone.",
  },
  {
    q: "How much does Trainy cost?",
    a: "Live train tracking, map view, PNR lookup, and station search are free with zero ads. Optional Trainy Pro starts at ₹49 for a single Journey Pass, ₹999/year for a Season Ticket, or ₹2,999 once for Lifetime.",
  },
  {
    q: "Where can I download it?",
    a: "Trainy is on the App Store for iPhone, running iOS 26 or later. It's free to download.",
  },
];
