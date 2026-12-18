export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://trainy.co.in";

export const APP_STORE_ID = "6845614058";
/** The full App Store listing address, as Apple publishes it. */
export const APP_STORE_URL = `https://apps.apple.com/us/app/trainy-indian-rail-tracker/id${APP_STORE_ID}`;
/** Android is in closed testing on Google Play: testers join the group, opt in, then install. */
export const ANDROID_PACKAGE = "in.co.trainy.app";
export const ANDROID_BETA_PATH = "/android";
export const ANDROID_TESTERS_GROUP_URL = "https://groups.google.com/g/trainy-testers";
export const ANDROID_OPT_IN_URL = `https://play.google.com/apps/testing/${ANDROID_PACKAGE}`;
export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
export const RAILRADAR_URL = "https://railradar.in/";
export const PRODUCT_HUNT_URL =
  "https://www.producthunt.com/posts/trainy?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-trainy";
/** Product Hunt's own badge image; it shows the live upvote count. */
export const PRODUCT_HUNT_BADGE_URL =
  "https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=trainy&theme=dark";

export type JourneyPhaseId = "before" | "station" | "onboard" | "after";

export interface JourneyPhase {
  id: JourneyPhaseId;
  label: string;
  shortLabel: string;
  leftPhase: JourneyPhaseId;
  rightPhase: JourneyPhaseId;
}

export const JOURNEY_PHASES: JourneyPhase[] = [
  {
    id: "before",
    label: "Before you leave",
    shortLabel: "Live Map",
    leftPhase: "station",
    rightPhase: "onboard",
  },
  {
    id: "station",
    label: "At the station",
    shortLabel: "Station",
    leftPhase: "before",
    rightPhase: "onboard",
  },
  {
    id: "onboard",
    label: "On board",
    shortLabel: "On Board",
    leftPhase: "station",
    rightPhase: "after",
  },
  {
    id: "after",
    label: "After arrival",
    shortLabel: "Passport",
    leftPhase: "onboard",
    rightPhase: "before",
  },
];

export const CREDIBILITY_ITEMS = [
  { stat: "8,600+", desc: "Indian Railways stations" },
  { stat: "10-Digit PNR", desc: "Coach, berth & chart sync" },
  { stat: "Lock Screen", desc: "Live on iPhone & Android", short: "iPhone & Android" },
  { stat: "Zero Ads", desc: "No account required" },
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

export const FAQS = [
  {
    q: "Where does Trainy’s information come from?",
    a: "From railway data services that report live running status, platforms, coach positions, and PNR status. Trainy brings it together cleanly and shows when it was last updated, because Indian Railways can adjust platforms and timings at short notice.",
  },
  {
    q: "Is Trainy part of IRCTC or Indian Railways?",
    a: "No. Trainy is an independent app crafted for Indian Railways passengers and is not affiliated with IRCTC, CRIS, or Indian Railways.",
  },
  {
    q: "What happens to my trips and PNRs?",
    a: "Trainy is private by default and requires zero account signup. Your trips, PNR history, and Trainy Passport stay on your phone.",
  },
  {
    q: "How much does Trainy cost?",
    a: "Everything is free on iPhone and Android. That includes platform and coach alerts, delay forecasts, weather, friend alerts and the full Passport. There are no ads, subscriptions or in-app purchases.",
  },
  {
    q: "Where can I download it?",
    a: "Trainy is on the App Store for iPhone, running iOS 26 or later, and free to download. The Android app is in beta on Google Play: join the testers at trainy.co.in/android.",
  },
];
