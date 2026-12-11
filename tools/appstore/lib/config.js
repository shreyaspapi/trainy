// Everything Trainy wants App Store Connect to say, in one place.

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const BUNDLE_ID = "in.co.trainy.app";
export const WIDGETS_BUNDLE_ID = "in.co.trainy.app.widgets";
export const PLATFORM = "IOS";
export const DEFAULT_VERSION = "1.1.0";
export const LOCALE = "en-US";
export const BASE_TERRITORY = "IND";

/**
 * Bundle IDs and the capabilities each should have.
 * Capability types are the API's CapabilityType enum (spec 4.6.1). Sign in with
 * Apple is APPLE_ID_AUTH; the "primary App ID" choice is the
 * APPLE_ID_AUTH_APP_CONSENT setting with option PRIMARY_APP_CONSENT.
 * https://developer.apple.com/documentation/appstoreconnectapi/post-v1-bundleidcapabilities
 */
export const BUNDLE_IDS = [
  {
    identifier: BUNDLE_ID,
    name: "Trainy",
    capabilities: [
      {
        type: "APPLE_ID_AUTH",
        settings: [{ key: "APPLE_ID_AUTH_APP_CONSENT", options: [{ key: "PRIMARY_APP_CONSENT" }] }],
      },
      { type: "PUSH_NOTIFICATIONS" },
      { type: "APP_GROUPS" },
      // WeatherKit (com.apple.developer.weatherkit) is needed too, but the API
      // has no capability type for it: tick WeatherKit for this App ID by hand
      // in the developer portal, under both Capabilities and App Services.
      // Usually on by default for explicit App IDs; a failure here is only a warning.
      { type: "IN_APP_PURCHASE", optional: true },
    ],
  },
  {
    identifier: WIDGETS_BUNDLE_ID,
    name: "Trainy Widgets",
    capabilities: [{ type: "APP_GROUPS" }],
  },
];

export const IAP_REVIEW_NOTE =
  "Trainy Pro unlocks platform alerts, the Lock Screen Live Activity, delay forecasts, where to stand and the full Passport. Following friends is free. Open any train and tap Pro, or Profile > Trainy Pro.";

/** One-time purchases. Prices are in INR in the base territory (India). */
export const IN_APP_PURCHASES = [
  {
    productId: "in.co.trainy.app.pro.journey",
    referenceName: "Journey Pass",
    type: "CONSUMABLE",
    priceInr: 49,
    displayName: "Journey Pass",
    description: "Trainy Pro for one train, from booking to arrival.",
  },
  {
    productId: "in.co.trainy.app.pro.lifetime",
    referenceName: "Lifetime",
    type: "NON_CONSUMABLE",
    priceInr: 2999,
    displayName: "Trainy Pro Lifetime",
    description: "Every Pro feature, for every train, for good.",
  },
];

export const SUBSCRIPTION_GROUP = {
  referenceName: "Trainy Pro",
  displayName: "Trainy Pro",
};

export const SUBSCRIPTION = {
  productId: "in.co.trainy.app.pro.season",
  referenceName: "Season Ticket",
  period: "ONE_YEAR",
  groupLevel: 1,
  priceInr: 999,
  displayName: "Season Ticket",
  description: "Every Pro feature for a year. Renews yearly.",
};

export const APP_INFO = {
  subtitle: "Live train status and PNR",
  privacyPolicyUrl: "https://trainy.co.in/privacy",
  primaryCategory: "TRAVEL",
  secondaryCategory: "NAVIGATION",
  contentRightsDeclaration: "USES_THIRD_PARTY_CONTENT",
};

export const VERSION_INFO = {
  supportUrl: "https://trainy.co.in/support",
  marketingUrl: "https://trainy.co.in",
  copyright: "2026 Shreyas Papinwar",
  releaseType: "MANUAL",
};

export const REVIEW_CONTACT = {
  contactFirstName: "Shreyas",
  contactLastName: "Papinwar",
  contactEmail: "shreyas@trainy.co.in",
  demoAccountRequired: false,
};

/**
 * Screenshot folders (from the design export) and the display type each goes to.
 * ScreenshotDisplayType enum, spec 4.6.1:
 * https://developer.apple.com/documentation/appstoreconnectapi/screenshotdisplaytype
 *  - APP_IPHONE_61 is the 6.1"/6.3" Dynamic Island class (1179x2556, 1206x2622).
 *  - APP_IPHONE_67 is the 6.7"/6.9" class (1290x2796, 1320x2868, 1260x2736).
 *  - APP_IPAD_PRO_3GEN_129 is the 12.9"/13" iPad class (2048x2732, 2064x2752).
 * Apple validates dimensions on upload; a mismatch comes back as an asset error.
 */
export const SCREENSHOT_SETS = [
  { folder: "2 iPhone 6.3 inch REQUIRED (1206x2622)", displayType: "APP_IPHONE_61", sizes: ["1206x2622", "1179x2556"] },
  { folder: "1 iPhone 6.9 inch (1320x2868)", displayType: "APP_IPHONE_67", sizes: ["1320x2868", "1290x2796", "1260x2736"] },
  { folder: "3 iPad 13 inch (2752x2064)", displayType: "APP_IPAD_PRO_3GEN_129", sizes: ["2064x2752", "2048x2732"] },
];

/** Field limits from App Store Connect Help (character counts). */
export const LIMITS = {
  subtitle: 30,
  promotionalText: 170,
  description: 4000,
  keywords: 100, // bytes, comma separated
  reviewNotes: 4000,
  whatsNew: 4000,
  iapDisplayName: 35,
  iapDescription: 55,
  referenceName: 64,
};

const here = dirname(fileURLToPath(import.meta.url));
export const LISTING_PATH = join(here, "..", "listing.json");

/** Returns a list of human-readable problems; empty when everything fits. */
export function validateTexts(listing) {
  const problems = [];
  const len = (s) => [...(s ?? "")].length;
  const check = (label, value, max) => {
    if (typeof value !== "string" || !value.trim()) problems.push(`${label} is empty`);
    else if (len(value) > max) problems.push(`${label} is ${len(value)} characters, the limit is ${max}`);
  };
  const noEmDash = (label, value) => {
    if (/[—]/.test(value ?? "")) problems.push(`${label} contains an em dash`);
  };
  check("listing.description", listing.description, LIMITS.description);
  check("listing.promotionalText", listing.promotionalText, LIMITS.promotionalText);
  check("listing.reviewNotes", listing.reviewNotes, LIMITS.reviewNotes);
  if (Buffer.byteLength(listing.keywords ?? "", "utf8") > LIMITS.keywords) {
    problems.push(`listing.keywords is ${Buffer.byteLength(listing.keywords, "utf8")} bytes, the limit is ${LIMITS.keywords}`);
  }
  if (/,\s|\s,/.test(listing.keywords ?? "")) problems.push("listing.keywords has spaces around commas (they count against the limit)");
  // What's New is optional: Apple refuses it on an app's first version.
  if (listing.whatsNew !== undefined) check("listing.whatsNew", listing.whatsNew, LIMITS.whatsNew);
  for (const k of ["description", "promotionalText", "reviewNotes", "keywords", "whatsNew"]) noEmDash(`listing.${k}`, listing[k]);

  check("subtitle", APP_INFO.subtitle, LIMITS.subtitle);
  for (const p of [...IN_APP_PURCHASES, SUBSCRIPTION]) {
    check(`${p.productId} display name`, p.displayName, LIMITS.iapDisplayName);
    check(`${p.productId} description`, p.description, LIMITS.iapDescription);
    check(`${p.productId} reference name`, p.referenceName, LIMITS.referenceName);
  }
  return problems;
}

export async function loadListing(path = LISTING_PATH) {
  const listing = JSON.parse(await readFile(path, "utf8"));
  const problems = validateTexts(listing);
  if (problems.length) throw new Error(`listing.json problems:\n  - ${problems.join("\n  - ")}`);
  return listing;
}
