// Pure planning helpers. Each takes what App Store Connect returned plus what we
// want, and says what (if anything) has to change. No I/O here, so it's all
// unit-tested in test/plan.test.js.

/** Treats CRLF and LF alike, and null/undefined/"" alike. */
function norm(v) {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "string") return v.replace(/\r\n/g, "\n");
  return v;
}

/**
 * Returns only the desired attributes whose current value differs.
 * @param {Record<string, any>} current
 * @param {Record<string, any>} desired
 */
export function diffAttributes(current, desired) {
  const out = {};
  for (const [k, v] of Object.entries(desired)) {
    if (v === undefined) continue;
    if (JSON.stringify(norm(current?.[k])) !== JSON.stringify(norm(v))) out[k] = v;
  }
  return out;
}

export const isEmpty = (o) => Object.keys(o).length === 0;

/**
 * Finds the price point whose customerPrice equals `amount` (e.g. "49.0" == 49).
 * @param {Array<{id: string, attributes: {customerPrice: string}}>} points
 */
export function findPricePoint(points, amount) {
  return points.find((p) => Math.abs(Number(p.attributes?.customerPrice) - amount) < 1e-6) ?? null;
}

/** Points nearest to `amount`, to suggest when there is no exact match. */
export function nearestPricePoints(points, amount, n = 3) {
  return [...points]
    .sort((a, b) => Math.abs(Number(a.attributes.customerPrice) - amount) - Math.abs(Number(b.attributes.customerPrice) - amount))
    .slice(0, n)
    .map((p) => p.attributes.customerPrice);
}

/**
 * Compares per-territory prices we want with those that exist.
 * @param {Map<string,string>} wanted   territory -> price point id
 * @param {Map<string,string>} existing territory -> price point id (current prices only)
 */
export function planTerritoryPrices(wanted, existing) {
  const create = [];
  const conflicts = [];
  let unchanged = 0;
  for (const [territory, pointId] of wanted) {
    const have = existing.get(territory);
    if (!have) create.push({ territory, pointId });
    else if (have !== pointId) conflicts.push({ territory, have, want: pointId });
    else unchanged++;
  }
  return { create, conflicts, unchanged };
}

/**
 * Picks the current price per territory from a list of subscriptionPrices:
 * the latest one whose startDate is empty or not in the future, ignoring
 * MONTHLY (12-month commitment) plan prices.
 * @param {any[]} prices  subscriptionPrices with territory and subscriptionPricePoint relationships
 * @param {string} today  YYYY-MM-DD
 */
export function currentPricesByTerritory(prices, today) {
  const best = new Map();
  for (const p of prices) {
    if (p.attributes?.planType === "MONTHLY") continue;
    const start = p.attributes?.startDate ?? "";
    if (start && start > today) continue;
    const territory = p.relationships?.territory?.data?.id;
    const point = p.relationships?.subscriptionPricePoint?.data?.id;
    if (!territory || !point) continue;
    const prev = best.get(territory);
    if (!prev || start > prev.start) best.set(territory, { start, point });
  }
  return new Map([...best].map(([t, v]) => [t, v.point]));
}

/**
 * Which capabilities are missing on a bundle ID.
 * @template {{type: string}} T
 * @param {Array<{attributes: {capabilityType: string}}>} existing
 * @param {T[]} desired
 * @returns {T[]}
 */
export function missingCapabilities(existing, desired) {
  const have = new Set(existing.map((c) => c.attributes?.capabilityType));
  return desired.filter((d) => !have.has(d.type));
}

/**
 * Decides what to do with a screenshot set.
 * keep: same files (by MD5) in the same order, all processed.
 * reorder: same files, different order.
 * replace: anything else. `slots` follows the wanted order; each slot either
 *   reuses an existing processed screenshot with the same MD5 (`id`) or names
 *   a file to upload (`file`). `remove` lists the existing screenshots not reused.
 * @template {{fileName: string, md5: string}} F
 * @param {F[]} files  in the wanted order
 * @param {Array<{id: string, attributes: {sourceFileChecksum?: string, assetDeliveryState?: {state: string}}}>} existing  in current order
 * @returns {{action: "keep"} | {action: "reorder", order: string[]} | {action: "replace", slots: Array<{id: string} | {file: F}>, remove: string[]}}
 */
export function planScreenshotSet(files, existing) {
  const sums = existing.map((s) => s.attributes?.sourceFileChecksum ?? null);
  const allComplete = existing.every((s) => s.attributes?.assetDeliveryState?.state === "COMPLETE");
  const want = files.map((f) => f.md5);
  if (allComplete && sums.length === want.length) {
    if (sums.every((s, i) => s === want[i])) return { action: "keep" };
    const sorted = (a) => [...a].sort().join(",");
    if (sorted(sums) === sorted(want) && new Set(want).size === want.length) {
      const byMd5 = new Map(existing.map((s) => [s.attributes.sourceFileChecksum, s.id]));
      return { action: "reorder", order: want.map((m) => byMd5.get(m)) };
    }
  }
  // Processed screenshots by checksum; each one is reused at most once.
  const reusable = new Map();
  for (const s of existing) {
    const sum = s.attributes?.sourceFileChecksum;
    if (!sum || s.attributes?.assetDeliveryState?.state !== "COMPLETE") continue;
    reusable.set(sum, [...(reusable.get(sum) ?? []), s.id]);
  }
  const slots = files.map((file) => {
    const id = reusable.get(file.md5)?.shift();
    return id ? { id } : { file };
  });
  const kept = new Set(slots.flatMap((s) => ("id" in s ? [s.id] : [])));
  return { action: "replace", slots, remove: existing.filter((s) => !kept.has(s.id)).map((s) => s.id) };
}

/**
 * For product metadata versions (inAppPurchaseVersions, subscriptionVersions,
 * subscriptionGroupVersions; API 4.4.1+). Decides which version to put
 * localizations on.
 * https://developer.apple.com/documentation/appstoreconnectapi/working-with-in-app-purchase-versions
 *
 * edit:   latest version is a draft; edit its localizations.
 * locked: latest version is in review; leave it alone.
 * live:   latest version is approved/rejected; only create a new draft if the text differs.
 * create: no version yet.
 * @param {Array<{id: string, attributes: {version?: number, state: string}}>} versions
 */
export function planProductVersion(versions) {
  if (!versions.length) return { mode: "create" };
  const latest = [...versions].sort((a, b) => (b.attributes?.version ?? 0) - (a.attributes?.version ?? 0))[0];
  const state = latest.attributes?.state;
  if (state === "PREPARE_FOR_SUBMISSION") return { mode: "edit", id: latest.id, state };
  if (["READY_FOR_REVIEW", "WAITING_FOR_REVIEW", "IN_REVIEW"].includes(state)) return { mode: "locked", id: latest.id, state };
  return { mode: "live", id: latest.id, state };
}

/** Editable App Store version states (appVersionState). */
export const EDITABLE_VERSION_STATES = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
]);

/** Picks the version with the given string, preferring an editable one. */
export function pickVersion(versions, versionString) {
  const matches = versions.filter((v) => v.attributes?.versionString === versionString);
  const state = (v) => v.attributes?.appVersionState ?? v.attributes?.appStoreState;
  return matches.find((v) => EDITABLE_VERSION_STATES.has(state(v))) ?? matches[0] ?? null;
}

/** Picks the appInfo that can still be edited (not the live one). */
export function pickEditableAppInfo(appInfos) {
  const live = new Set(["READY_FOR_DISTRIBUTION", "ACCEPTED", "READY_FOR_SALE", "REPLACED_WITH_NEW_INFO"]);
  const st = (i) => i.attributes?.state ?? i.attributes?.appStoreState;
  return appInfos.find((i) => !live.has(st(i))) ?? appInfos[0] ?? null;
}

/**
 * Age rating declaration that rates the app 4+: every content descriptor NONE,
 * every yes/no question false, no overrides.
 * Attribute set from AgeRatingDeclarationUpdateRequest in the 4.6.1 spec (the
 * 2025 age rating update added ageAssurance, advertising, healthOrWellnessTopics,
 * messagingAndChat, parentalControls, userGeneratedContent and others; the
 * gambling and medical fields changed shape).
 * https://developer.apple.com/documentation/appstoreconnectapi/patch-v1-ageratingdeclarations-_id_
 */
export const AGE_RATING_NONE = Object.freeze({
  // Frequency questions: NONE | INFREQUENT_OR_MILD | FREQUENT_OR_INTENSE (| INFREQUENT | FREQUENT)
  alcoholTobaccoOrDrugUseOrReferences: "NONE",
  contests: "NONE",
  gamblingSimulated: "NONE",
  gunsOrOtherWeapons: "NONE",
  horrorOrFearThemes: "NONE",
  matureOrSuggestiveThemes: "NONE",
  medicalOrTreatmentInformation: "NONE",
  profanityOrCrudeHumor: "NONE",
  sexualContentGraphicAndNudity: "NONE",
  sexualContentOrNudity: "NONE",
  violenceCartoonOrFantasy: "NONE",
  violenceRealistic: "NONE",
  violenceRealisticProlongedGraphicOrSadistic: "NONE",
  // Yes/no questions
  advertising: false,
  ageAssurance: false,
  datingAndRelationships: false,
  gambling: false,
  healthOrWellnessTopics: false,
  lootBox: false,
  messagingAndChat: false,
  parentalControls: false,
  sharedLocation: false,
  socialMedia: false,
  socialMediaAgeRestricted: false,
  unrestrictedWebAccess: false,
  userGeneratedContent: false,
  // Overrides (ageRatingOverride is deprecated in favour of ageRatingOverrideV2)
  ageRatingOverrideV2: "NONE",
  koreaAgeRatingOverride: "NONE",
});

/**
 * Plans app territory availability (appAvailabilities v2).
 * @param {string[]} allTerritories
 * @param {null | {availableInNewTerritories: boolean, territories: Array<{id: string, territory: string, available: boolean}>}} current
 */
export function planAppAvailability(allTerritories, current) {
  if (!current) return { action: "create", territories: allTerritories };
  const byTerritory = new Map(current.territories.map((t) => [t.territory, t]));
  const enable = current.territories.filter((t) => !t.available).map((t) => t.id);
  const missing = allTerritories.filter((t) => !byTerritory.has(t));
  return { action: enable.length || missing.length ? "update" : "keep", enable, missing, newTerritoriesOff: !current.availableInNewTerritories };
}

/** Whether a product's availability covers every territory and new ones. */
export function availabilityComplete(allTerritories, availableInNewTerritories, availableTerritoryIds) {
  if (!availableInNewTerritories) return false;
  const have = new Set(availableTerritoryIds);
  return allTerritories.every((t) => have.has(t));
}

/** Newest VALID build, or the one with the given build number. */
export function pickBuild(builds, buildNumber) {
  const valid = builds.filter((b) => !b.attributes?.expired);
  if (buildNumber) return valid.find((b) => b.attributes?.version === String(buildNumber)) ?? null;
  return (
    valid
      .filter((b) => b.attributes?.processingState === "VALID")
      .sort((a, b) => String(b.attributes.uploadedDate).localeCompare(String(a.attributes.uploadedDate)))[0] ?? null
  );
}
