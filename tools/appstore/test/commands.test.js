// Idempotency: each command against a fake App Store Connect. When everything
// already matches, a command must write nothing; when something differs, it
// must write exactly that.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ctx, fakeAsc, list, one } from "./helpers.js";
import { bundleIds } from "../commands/bundle-ids.js";
import { metadata } from "../commands/metadata.js";
import { iap } from "../commands/iap.js";
import { submit } from "../commands/submit.js";
import { AGE_RATING_NONE } from "../lib/plan.js";
import { IAP_REVIEW_NOTE, LISTING_PATH } from "../lib/config.js";

const APP = { type: "apps", id: "100", attributes: { name: "Trainy", bundleId: "in.co.trainy.app", primaryLocale: "en-US", contentRightsDeclaration: "USES_THIRD_PARTY_CONTENT" } };
const TERRITORIES = ["GBR", "IND", "USA"];
const territoriesRoute = () => list(TERRITORIES.map((id) => ({ type: "territories", id })));
const writeSummary = (f) => f.writes().map((w) => `${w.method} ${w.path}`);

// ---------- bundle-ids ----------

function bundleRoutes({ widget = true, appCaps = ["APPLE_ID_AUTH", "PUSH_NOTIFICATIONS", "APP_GROUPS", "IN_APP_PURCHASE"], widgetCaps = ["APP_GROUPS"] } = {}) {
  const ids = [{ type: "bundleIds", id: "B1", attributes: { identifier: "in.co.trainy.app", name: "Trainy", platform: "IOS" } }];
  if (widget) ids.push({ type: "bundleIds", id: "B2", attributes: { identifier: "in.co.trainy.app.widgets", name: "Trainy Widgets", platform: "IOS" } });
  const caps = (types) => list(types.map((t, i) => ({ type: "bundleIdCapabilities", id: `C${i}`, attributes: { capabilityType: t } })));
  return {
    // Like the real API, the identifier filter also returns longer ids with the same start.
    "GET /v1/bundleIds": ({ url }) => list(ids.filter((b) => b.attributes.identifier.startsWith(url.searchParams.get("filter[identifier]")))),
    "GET /v1/bundleIds/B1/bundleIdCapabilities": () => caps(appCaps),
    "GET /v1/bundleIds/B2/bundleIdCapabilities": () => caps(widgetCaps),
    "GET /v1/bundleIds/B3/bundleIdCapabilities": () => caps([]),
    "POST /v1/bundleIds": ({ body }) => one({ type: "bundleIds", id: "B3", attributes: body.data.attributes }),
    "POST /v1/bundleIdCapabilities": ({ body }) => one({ type: "bundleIdCapabilities", id: "N", attributes: body.data.attributes }),
  };
}

test("bundle-ids: nothing to do when both ids and capabilities exist", async () => {
  const f = fakeAsc(bundleRoutes());
  await bundleIds(ctx(f.api));
  assert.deepEqual(f.writes(), []);
});

test("bundle-ids: creates the widget id and the missing capabilities", async () => {
  const f = fakeAsc(bundleRoutes({ widget: false, appCaps: ["PUSH_NOTIFICATIONS", "IN_APP_PURCHASE"] }));
  await bundleIds(ctx(f.api));
  const w = f.writes();
  assert.deepEqual(writeSummary(f), ["POST /v1/bundleIdCapabilities", "POST /v1/bundleIdCapabilities", "POST /v1/bundleIds", "POST /v1/bundleIdCapabilities"]);
  assert.deepEqual(w[0].body.data.attributes, {
    capabilityType: "APPLE_ID_AUTH",
    settings: [{ key: "APPLE_ID_AUTH_APP_CONSENT", options: [{ key: "PRIMARY_APP_CONSENT" }] }],
  });
  assert.deepEqual(w[0].body.data.relationships.bundleId.data, { type: "bundleIds", id: "B1" });
  assert.equal(w[1].body.data.attributes.capabilityType, "APP_GROUPS");
  assert.deepEqual(w[2].body.data.attributes, { identifier: "in.co.trainy.app.widgets", name: "Trainy Widgets", platform: "IOS" });
  assert.deepEqual(w[3].body.data.relationships.bundleId.data.id, "B3");
});

test("bundle-ids --dry-run writes nothing", async () => {
  const f = fakeAsc(bundleRoutes({ widget: false, appCaps: [] }), { dryRun: true });
  await bundleIds(ctx(f.api));
  assert.deepEqual(f.writes(), []);
  assert.ok(f.lines.some((l) => l.includes("[dry-run] would POST /v1/bundleIdCapabilities  APPLE_ID_AUTH")));
});

// ---------- metadata ----------

async function metadataRoutes(overrides = {}) {
  const listing = JSON.parse(await readFile(LISTING_PATH, "utf8"));
  const state = {
    app: APP,
    infoRels: { primaryCategory: { data: { type: "appCategories", id: "TRAVEL" } }, secondaryCategory: { data: { type: "appCategories", id: "NAVIGATION" } } },
    infoLoc: { subtitle: "Live train status and PNR", privacyPolicyUrl: "https://trainy.co.in/privacy" },
    age: { ...AGE_RATING_NONE },
    version: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION", copyright: "2026 Shreyas Papinwar", releaseType: "MANUAL" },
    versionLoc: { locale: "en-US", description: listing.description, keywords: listing.keywords, promotionalText: listing.promotionalText, supportUrl: "https://trainy.co.in/support", marketingUrl: "https://trainy.co.in", whatsNew: listing.whatsNew },
    review: { contactFirstName: "Shreyas", contactLastName: "Papinwar", contactEmail: "shreyas@trainy.co.in", contactPhone: "+91 00000 00000", demoAccountRequired: false, notes: listing.reviewNotes },
    priceSchedule: true,
    availability: true,
    ...overrides,
  };
  return {
    "GET /v1/apps": () => list([state.app]),
    "GET /v1/apps/100/appInfos": () => list([{ type: "appInfos", id: "I1", attributes: { state: "PREPARE_FOR_SUBMISSION" }, relationships: state.infoRels }]),
    "GET /v1/appInfos/I1/appInfoLocalizations": () => list([{ type: "appInfoLocalizations", id: "IL1", attributes: { locale: "en-US", name: "Trainy", ...state.infoLoc } }]),
    "GET /v1/appInfos/I1/ageRatingDeclaration": () => one({ type: "ageRatingDeclarations", id: "AR1", attributes: state.age }),
    "GET /v1/apps/100/appStoreVersions": () => list([{ type: "appStoreVersions", id: "V1", attributes: state.version }]),
    "GET /v1/appStoreVersions/V1/appStoreVersionLocalizations": () => list([{ type: "appStoreVersionLocalizations", id: "VL1", attributes: state.versionLoc }]),
    "GET /v1/appStoreVersions/V1/appStoreReviewDetail": () => one({ type: "appStoreReviewDetails", id: "RD1", attributes: state.review }),
    "GET /v1/apps/100/appPricePoints": () => list([{ type: "appPricePoints", id: "FREE", attributes: { customerPrice: "0.0" } }, { type: "appPricePoints", id: "P1", attributes: { customerPrice: "29.0" } }]),
    "GET /v1/apps/100/appPriceSchedule": () =>
      state.priceSchedule ? one({ type: "appPriceSchedules", id: "100", relationships: { baseTerritory: { data: { type: "territories", id: "IND" } } } }) : { data: null },
    "GET /v1/appPriceSchedules/100/manualPrices": () =>
      list([{ type: "appPrices", id: "AP1", attributes: { startDate: null, manual: true }, relationships: { appPricePoint: { data: { type: "appPricePoints", id: "FREE" } } } }]),
    "GET /v1/territories": territoriesRoute,
    "GET /v1/apps/100/appAvailabilityV2": () => (state.availability ? one({ type: "appAvailabilities", id: "AV1", attributes: { availableInNewTerritories: true } }) : { data: null }),
    "GET /v2/appAvailabilities/AV1/territoryAvailabilities": () =>
      list(TERRITORIES.map((t) => ({ type: "territoryAvailabilities", id: `TA-${t}`, attributes: { available: true }, relationships: { territory: { data: { type: "territories", id: t } } } }))),
    "PATCH /v1/*": ({ body }) => one(body.data),
    "POST /v1/*": ({ body }) => one({ ...body.data, id: "NEW" }),
    "POST /v2/*": ({ body }) => one({ ...body.data, id: "NEW" }),
  };
}

test("metadata: nothing to do when everything matches", async () => {
  const f = fakeAsc(await metadataRoutes());
  const c = ctx(f.api, { env: { ASC_CONTACT_PHONE: "+91 00000 00000" } });
  await metadata(c);
  assert.deepEqual(writeSummary(f), []);
  assert.deepEqual(c.warnings, []);
});

test("metadata: writes only the fields that differ", async () => {
  const f = fakeAsc(
    await metadataRoutes({
      app: { ...APP, attributes: { ...APP.attributes, contentRightsDeclaration: null } },
      infoRels: { primaryCategory: { data: { type: "appCategories", id: "TRAVEL" } }, secondaryCategory: { data: null } },
      age: { ...AGE_RATING_NONE, messagingAndChat: true, violenceRealistic: "INFREQUENT_OR_MILD" },
      version: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION", copyright: null, releaseType: "AFTER_APPROVAL" },
      priceSchedule: false,
      availability: false,
    }),
  );
  const c = ctx(f.api, { env: { ASC_CONTACT_PHONE: "+91 00000 00000" } });
  await metadata(c);
  const w = f.writes();
  assert.deepEqual(writeSummary(f), [
    "PATCH /v1/apps/100",
    "PATCH /v1/appInfos/I1",
    "PATCH /v1/ageRatingDeclarations/AR1",
    "PATCH /v1/appStoreVersions/V1",
    "POST /v1/appPriceSchedules",
    "POST /v2/appAvailabilities",
  ]);
  assert.deepEqual(w[0].body.data.attributes, { contentRightsDeclaration: "USES_THIRD_PARTY_CONTENT" });
  assert.deepEqual(w[1].body.data.relationships, { secondaryCategory: { data: { type: "appCategories", id: "NAVIGATION" } } });
  assert.deepEqual(w[2].body.data.attributes, { messagingAndChat: false, violenceRealistic: "NONE" });
  assert.deepEqual(w[3].body.data.attributes, { copyright: "2026 Shreyas Papinwar", releaseType: "MANUAL" });
  // Free, base territory India, one manual price.
  assert.deepEqual(w[4].body.data.relationships.baseTerritory.data, { type: "territories", id: "IND" });
  assert.deepEqual(w[4].body.included, [{ type: "appPrices", id: "${price1}", attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: "appPricePoints", id: "FREE" } } } }]);
  // Every territory, inline-created.
  assert.equal(w[5].body.data.attributes.availableInNewTerritories, true);
  assert.deepEqual(w[5].body.data.relationships.territoryAvailabilities.data.map((d) => d.id), ["${GBR}", "${IND}", "${USA}"]);
  assert.deepEqual(w[5].body.included[1], {
    type: "territoryAvailabilities",
    id: "${IND}",
    attributes: { available: true, releaseDate: null, preOrderEnabled: false },
    relationships: { territory: { data: { type: "territories", id: "IND" } } },
  });
});

test("metadata: without ASC_CONTACT_PHONE it warns and leaves the phone alone", async () => {
  const f = fakeAsc(await metadataRoutes());
  const c = ctx(f.api, { env: {} });
  await metadata(c);
  assert.deepEqual(writeSummary(f), []);
  assert.ok(c.warnings.some((w) => w.includes("ASC_CONTACT_PHONE")));
});

// ---------- iap ----------

function iapRoutes({ subPrices = ["IND", "USA", "GBR"], journeyLocName = "Journey Pass", subVersions = "PREPARE_FOR_SUBMISSION" } = {}) {
  const iaps = [
    { type: "inAppPurchases", id: "J", attributes: { productId: "in.co.trainy.app.pro.journey", inAppPurchaseType: "CONSUMABLE", name: "Journey Pass", reviewNote: IAP_REVIEW_NOTE, state: "READY_TO_SUBMIT" } },
    { type: "inAppPurchases", id: "L", attributes: { productId: "in.co.trainy.app.pro.lifetime", inAppPurchaseType: "NON_CONSUMABLE", name: "Lifetime", reviewNote: IAP_REVIEW_NOTE, familySharable: false, state: "READY_TO_SUBMIT" } },
  ];
  const ptsFor = (prefix, amounts) => list(amounts.map((a) => ({ type: "x", id: `${prefix}-${a}`, attributes: { customerPrice: `${a}.0` } })));
  const shot = (id) => one({ type: "x", id, attributes: { fileName: "review.png", sourceFileChecksum: "abc", assetDeliveryState: { state: "COMPLETE" } } });
  const loc = (id, name, description) => list([{ type: "x", id, attributes: { locale: "en-US", name, ...(description ? { description } : {}) } }]);
  const sp = (t, point) => ({ type: "subscriptionPrices", id: `SP-${t}`, attributes: { startDate: null }, relationships: { territory: { data: { type: "territories", id: t } }, subscriptionPricePoint: { data: { type: "subscriptionPricePoints", id: point } } } });
  const subPoint = { IND: "S-IND-999", USA: "S-USA-14", GBR: "S-GBR-12" };
  return {
    "GET /v1/apps": () => list([APP]),
    "GET /v1/territories": territoriesRoute,
    "GET /v1/apps/100/inAppPurchasesV2": ({ url }) => {
      const want = url.searchParams.get("filter[productId]");
      return list(want ? iaps.filter((p) => p.attributes.productId === want) : iaps);
    },
    // Availability: complete for both
    "GET /v2/inAppPurchases/J/inAppPurchaseAvailability": () => one({ type: "inAppPurchaseAvailabilities", id: "AJ", attributes: { availableInNewTerritories: true } }),
    "GET /v2/inAppPurchases/L/inAppPurchaseAvailability": () => one({ type: "inAppPurchaseAvailabilities", id: "AL", attributes: { availableInNewTerritories: true } }),
    "GET /v1/inAppPurchaseAvailabilities/AJ/availableTerritories": territoriesRoute,
    "GET /v1/inAppPurchaseAvailabilities/AL/availableTerritories": territoriesRoute,
    // Prices: base IND set to the right points
    "GET /v2/inAppPurchases/J/pricePoints": () => ptsFor("J", [39, 49, 59]),
    "GET /v2/inAppPurchases/L/pricePoints": () => ptsFor("L", [2999]),
    "GET /v2/inAppPurchases/J/iapPriceSchedule": () => one({ type: "inAppPurchasePriceSchedules", id: "J", relationships: { baseTerritory: { data: { type: "territories", id: "IND" } } } }),
    "GET /v2/inAppPurchases/L/iapPriceSchedule": () => one({ type: "inAppPurchasePriceSchedules", id: "L", relationships: { baseTerritory: { data: { type: "territories", id: "IND" } } } }),
    "GET /v1/inAppPurchasePriceSchedules/J/manualPrices": () => list([{ type: "inAppPurchasePrices", id: "x", attributes: { startDate: null }, relationships: { inAppPurchasePricePoint: { data: { id: "J-49" } } } }]),
    "GET /v1/inAppPurchasePriceSchedules/L/manualPrices": () => list([{ type: "inAppPurchasePrices", id: "y", attributes: { startDate: null }, relationships: { inAppPurchasePricePoint: { data: { id: "L-2999" } } } }]),
    // Metadata versions
    "GET /v2/inAppPurchases/J/versions": () => list([{ type: "inAppPurchaseVersions", id: "JV", attributes: { version: 1, state: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v2/inAppPurchases/L/versions": () => list([{ type: "inAppPurchaseVersions", id: "LV", attributes: { version: 1, state: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/inAppPurchaseVersions/JV/localizations": () => loc("JL", journeyLocName, "Trainy Pro for one train, from booking to arrival."),
    "GET /v1/inAppPurchaseVersions/LV/localizations": () => loc("LL", "Trainy Pro Lifetime", "Every Pro feature, for every train, for good."),
    "GET /v2/inAppPurchases/J/appStoreReviewScreenshot": () => shot("JS"),
    "GET /v2/inAppPurchases/L/appStoreReviewScreenshot": () => shot("LS"),
    // Subscription group and subscription
    "GET /v1/apps/100/subscriptionGroups": () => list([{ type: "subscriptionGroups", id: "G", attributes: { referenceName: "Trainy Pro" } }]),
    "GET /v1/subscriptionGroups/G/versions": () => list([{ type: "subscriptionGroupVersions", id: "GV", attributes: { version: 1, state: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/subscriptionGroupVersions/GV/localizations": () => loc("GL", "Trainy Pro"),
    "GET /v1/subscriptionGroups/G/subscriptions": () =>
      list([{ type: "subscriptions", id: "S", attributes: { productId: "in.co.trainy.app.pro.season", name: "Season Ticket", subscriptionPeriod: "ONE_YEAR", groupLevel: 1, familySharable: false, reviewNote: IAP_REVIEW_NOTE, state: "READY_TO_SUBMIT" } }]),
    "GET /v1/subscriptions/S/subscriptionAvailability": () => one({ type: "subscriptionAvailabilities", id: "AS", attributes: { availableInNewTerritories: true } }),
    "GET /v1/subscriptionAvailabilities/AS/availableTerritories": territoriesRoute,
    "GET /v1/subscriptions/S/pricePoints": () => list([{ type: "subscriptionPricePoints", id: "S-IND-999", attributes: { customerPrice: "999.0" } }]),
    "GET /v1/subscriptionPricePoints/S-IND-999/equalizations": () =>
      list(["USA", "GBR"].map((t) => ({ type: "subscriptionPricePoints", id: subPoint[t], relationships: { territory: { data: { type: "territories", id: t } } } }))),
    "GET /v1/subscriptions/S/prices": () => list(subPrices.map((t) => sp(t, subPoint[t]))),
    "GET /v1/subscriptions/S/versions": () => list([{ type: "subscriptionVersions", id: "SV", attributes: { version: 1, state: subVersions } }]),
    "GET /v1/subscriptionVersions/SV/localizations": () => loc("SL", "Season Ticket", "Every Pro feature for a year. Renews yearly."),
    "GET /v1/subscriptions/S/appStoreReviewScreenshot": () => shot("SS"),
    "POST /v1/*": ({ body }) => one({ ...body.data, id: "NEW" }),
    "POST /v2/*": ({ body }) => one({ ...body.data, id: "NEW" }),
    "PATCH /v2/*": ({ body }) => one(body.data),
  };
}

test("iap: nothing to do when all products are set up", async () => {
  const f = fakeAsc(iapRoutes());
  const c = ctx(f.api);
  await iap(c);
  assert.deepEqual(writeSummary(f), []);
  assert.deepEqual(c.warnings, []);
});

test("iap: adds equalized subscription prices only where missing, fixes a localization", async () => {
  const f = fakeAsc(iapRoutes({ subPrices: ["IND"], journeyLocName: "Old name" }));
  await iap(ctx(f.api));
  const w = f.writes();
  assert.deepEqual(writeSummary(f), ["PATCH /v2/inAppPurchaseLocalizations/JL", "POST /v1/subscriptionPrices", "POST /v1/subscriptionPrices"]);
  assert.deepEqual(w[0].body.data.attributes, { name: "Journey Pass" });
  const posted = w.slice(1).map((x) => [x.body.data.relationships.territory.data.id, x.body.data.relationships.subscriptionPricePoint.data.id]);
  assert.deepEqual(posted.sort(), [["GBR", "S-GBR-12"], ["USA", "S-USA-14"]]);
  assert.deepEqual(w[1].body.data.relationships.subscription.data, { type: "subscriptions", id: "S" });
});

test("iap: a subscription version in review is left alone when its text differs", async () => {
  const routes = iapRoutes({ subVersions: "WAITING_FOR_REVIEW" });
  routes["GET /v1/subscriptionVersions/SV/localizations"] = () => list([{ type: "x", id: "SL", attributes: { locale: "en-US", name: "Old", description: "Old" } }]);
  const f = fakeAsc(routes);
  const c = ctx(f.api);
  await iap(c);
  assert.deepEqual(writeSummary(f), []);
  assert.ok(c.warnings.some((w) => w.includes("WAITING_FOR_REVIEW")));
});

// ---------- submit ----------

function submitRoutes({ refuseIap = false, drafts = [] } = {}) {
  const r = iapRoutes();
  return {
    ...r,
    "GET /v1/apps/100/appStoreVersions": () => list([{ type: "appStoreVersions", id: "V1", attributes: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/builds": () => list([{ type: "builds", id: "BLD", attributes: { version: "12", processingState: "VALID", uploadedDate: "2026-12-09T10:00:00Z", usesNonExemptEncryption: null } }]),
    "GET /v1/appStoreVersions/V1/build": () => ({ data: null }),
    "PATCH /v1/builds/BLD": ({ body }) => one(body.data),
    "PATCH /v1/appStoreVersions/V1/relationships/build": () => null,
    "GET /v1/reviewSubmissions": () => list(drafts),
    "POST /v1/reviewSubmissions": () => one({ type: "reviewSubmissions", id: "RS", attributes: { state: "READY_FOR_REVIEW" } }),
    "GET /v1/reviewSubmissions/RS/items": () => list([]),
    "POST /v1/reviewSubmissionItems": ({ body }) =>
      refuseIap && !body.data.relationships.appStoreVersion
        ? new Response(JSON.stringify({ errors: [{ status: "409", code: "STATE_ERROR", title: "x", detail: "first In-App Purchase must be submitted with a version" }] }), { status: 409 })
        : one({ type: "reviewSubmissionItems", id: "IT" }),
    "PATCH /v1/reviewSubmissions/RS": () => one({ type: "reviewSubmissions", id: "RS", attributes: { state: "WAITING_FOR_REVIEW" } }),
  };
}

test("submit: attaches the build, adds the version and 4 purchase versions, submits", async () => {
  const f = fakeAsc(submitRoutes());
  const code = await submit(ctx(f.api));
  assert.equal(code, undefined);
  const w = f.writes();
  assert.deepEqual(writeSummary(f), [
    "PATCH /v1/builds/BLD",
    "PATCH /v1/appStoreVersions/V1/relationships/build",
    "POST /v1/reviewSubmissions",
    ...Array(5).fill("POST /v1/reviewSubmissionItems"),
    "PATCH /v1/reviewSubmissions/RS",
  ]);
  assert.deepEqual(w[0].body.data.attributes, { usesNonExemptEncryption: false });
  assert.deepEqual(w[1].body, { data: { type: "builds", id: "BLD" } });
  const kinds = w.slice(3, 8).map((x) => Object.keys(x.body.data.relationships).find((k) => k !== "reviewSubmission"));
  assert.deepEqual(kinds, ["appStoreVersion", "inAppPurchaseVersion", "inAppPurchaseVersion", "subscriptionGroupVersion", "subscriptionVersion"]);
  assert.deepEqual(w.at(-1).body.data.attributes, { submitted: true });
});

test("submit --version-only: never looks up purchases, so a lookup error can't stop it", async () => {
  const routes = submitRoutes();
  routes["GET /v1/apps/100/inAppPurchasesV2"] = () => /** @type {any} */ (new Response(JSON.stringify({ errors: [{ status: "403", code: "FORBIDDEN_ERROR", title: "x" }] }), { status: 403 }));
  const f = fakeAsc(routes);
  const code = await submit(ctx(f.api, { opts: { "version-only": true } }));
  assert.equal(code, undefined);
  assert.deepEqual(writeSummary(f), [
    "PATCH /v1/builds/BLD",
    "PATCH /v1/appStoreVersions/V1/relationships/build",
    "POST /v1/reviewSubmissions",
    "POST /v1/reviewSubmissionItems",
    "PATCH /v1/reviewSubmissions/RS",
  ]);
  assert.ok(!f.requests.some((r) => /inAppPurchases|subscription/i.test(r.path)), "no purchase lookups");
});

test("submit --dry-run: the preview of a new submission follows --draft and --version-only", async () => {
  const run = async (opts) => {
    const f = fakeAsc(submitRoutes(), { dryRun: true });
    const c = ctx(f.api, { opts });
    await submit(c);
    assert.deepEqual(f.writes(), []);
    return c.lines.filter((l) => l.includes("(dry-run)"));
  };
  const full = await run({});
  assert.match(full[0], /would add: appStoreVersion V1, inAppPurchaseVersion /);
  assert.match(full[1], /submitted=true/);

  const appOnly = await run({ "version-only": true, draft: true });
  assert.equal(appOnly[0], "  (dry-run) would add: appStoreVersion V1");
  assert.doesNotMatch(appOnly[1], /submitted=true/);
  assert.match(appOnly[1], /--draft/);
});

test("submit: if Apple refuses the purchases, it stops before submitting", async () => {
  const f = fakeAsc(submitRoutes({ refuseIap: true, drafts: [{ type: "reviewSubmissions", id: "RS", attributes: { state: "READY_FOR_REVIEW", platform: "IOS" } }] }));
  const c = ctx(f.api);
  const code = await submit(c);
  assert.equal(code, 2);
  assert.ok(!writeSummary(f).includes("PATCH /v1/reviewSubmissions/RS"));
  assert.ok(!writeSummary(f).includes("POST /v1/reviewSubmissions"), "reuses the existing draft");
  assert.ok(c.lines.some((l) => l.includes("Add for Review")));
});
