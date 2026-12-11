// metadata: app info, age rating, the 1.0 version's listing, review details,
// price (free) and availability (all territories).
//
// Endpoints (App Store Connect API 4.6.1):
//   PATCH /v1/apps/{id}                          contentRightsDeclaration
//   PATCH /v1/appInfos/{id}                      primaryCategory / secondaryCategory (appCategories ids)
//   POST/PATCH /v1/appInfoLocalizations          subtitle, privacyPolicyUrl
//   GET /v1/appInfos/{id}/ageRatingDeclaration, PATCH /v1/ageRatingDeclarations/{id}
//     (the declaration moved from the version to appInfo; attributes per the 2025 age rating update)
//   POST/PATCH /v1/appStoreVersions               copyright, releaseType
//   POST/PATCH /v1/appStoreVersionLocalizations   description, keywords, promotionalText, supportUrl, marketingUrl
//   POST/PATCH /v1/appStoreReviewDetails
//   GET /v1/apps/{id}/appPricePoints?filter[territory]=IND, POST /v1/appPriceSchedules
//     https://developer.apple.com/documentation/appstoreconnectapi/post-v1-apppriceschedules
//   GET /v1/apps/{id}/appAvailabilityV2, POST /v2/appAvailabilities, PATCH /v1/territoryAvailabilities/{id}
//     https://developer.apple.com/documentation/appstoreconnectapi/post-v2-appavailabilities

import { indexIncluded, ref, relId } from "../lib/client.js";
import { APP_INFO, BASE_TERRITORY, LOCALE, PLATFORM, REVIEW_CONTACT, VERSION_INFO, loadListing } from "../lib/config.js";
import { allTerritories, findApp, findVersion, today, versionState } from "../lib/app.js";
import {
  AGE_RATING_NONE,
  EDITABLE_VERSION_STATES,
  diffAttributes,
  findPricePoint,
  isEmpty,
  pickEditableAppInfo,
  planAppAvailability,
} from "../lib/plan.js";

export async function metadata({ api, log, warn, opts, env }) {
  const listing = await loadListing();
  const app = await findApp(api);
  log(`App ${app.id} (${app.attributes.name})`);

  // Content rights
  const appDiff = diffAttributes(app.attributes, { contentRightsDeclaration: APP_INFO.contentRightsDeclaration });
  if (isEmpty(appDiff)) log("  content rights: nothing to change");
  else await api.patch(`/v1/apps/${app.id}`, { data: { type: "apps", id: app.id, attributes: appDiff } }, { label: "contentRightsDeclaration" });

  await appInfoSteps({ api, log, warn }, app);
  await versionSteps({ api, log, warn }, app, listing, opts.version, env);
  await priceSteps({ api, log }, app);
  await availabilitySteps({ api, log, warn }, app);
}

async function appInfoSteps({ api, log, warn }, app) {
  const infos = await api.getAll(`/v1/apps/${app.id}/appInfos`, { include: "primaryCategory,secondaryCategory", limit: 50 });
  const info = pickEditableAppInfo(infos.data);
  if (!info) throw new Error("The app has no appInfo record");
  log(`App info ${info.id} (${info.attributes.state ?? info.attributes.appStoreState})`);

  // Categories
  const rels = {};
  if (relId(info, "primaryCategory") !== APP_INFO.primaryCategory) rels.primaryCategory = ref("appCategories", APP_INFO.primaryCategory);
  if (relId(info, "secondaryCategory") !== APP_INFO.secondaryCategory) rels.secondaryCategory = ref("appCategories", APP_INFO.secondaryCategory);
  if (isEmpty(rels)) log("  categories: nothing to change");
  else await api.patch(`/v1/appInfos/${info.id}`, { data: { type: "appInfos", id: info.id, relationships: rels } }, { label: `categories ${APP_INFO.primaryCategory}/${APP_INFO.secondaryCategory}` });

  // Localized app info
  const desired = { subtitle: APP_INFO.subtitle, privacyPolicyUrl: APP_INFO.privacyPolicyUrl };
  const locs = await api.getAll(`/v1/appInfos/${info.id}/appInfoLocalizations`, { "filter[locale]": LOCALE });
  const loc = locs.data.find((l) => l.attributes?.locale === LOCALE);
  if (!loc) {
    await api.post(
      "/v1/appInfoLocalizations",
      { data: { type: "appInfoLocalizations", attributes: { locale: LOCALE, name: app.attributes.name, ...desired }, relationships: { appInfo: ref("appInfos", info.id) } } },
      { label: `${LOCALE} subtitle, privacy policy URL` },
    );
  } else {
    const diff = diffAttributes(loc.attributes, desired);
    if (isEmpty(diff)) log(`  ${LOCALE} subtitle and privacy URL: nothing to change`);
    else await api.patch(`/v1/appInfoLocalizations/${loc.id}`, { data: { type: "appInfoLocalizations", id: loc.id, attributes: diff } }, { label: Object.keys(diff).join(", ") });
  }

  // Age rating
  const decl = await api.getOrNull(`/v1/appInfos/${info.id}/ageRatingDeclaration`);
  if (!decl) {
    warn("no age rating declaration found on the app info; set it in App Store Connect");
    return;
  }
  const ageDiff = diffAttributes(decl.data.attributes, AGE_RATING_NONE);
  if (isEmpty(ageDiff)) log("  age rating: all NONE/false already (4+)");
  else {
    await api.patch(
      `/v1/ageRatingDeclarations/${decl.data.id}`,
      { data: { type: "ageRatingDeclarations", id: decl.data.id, attributes: ageDiff } },
      { label: `age rating: ${Object.keys(ageDiff).length} field(s) to NONE/false` },
    );
  }
}

async function versionSteps({ api, log, warn }, app, listing, versionString, env) {
  let version = await findVersion(api, app.id, versionString, { required: false });
  const versionAttrs = { copyright: VERSION_INFO.copyright, releaseType: VERSION_INFO.releaseType };
  if (!version) {
    const created = await api.post(
      "/v1/appStoreVersions",
      { data: { type: "appStoreVersions", attributes: { platform: PLATFORM, versionString, ...versionAttrs }, relationships: { app: ref("apps", app.id) } } },
      { label: `iOS ${versionString}` },
    );
    if (!created) {
      log("  (dry-run) version localization and review details follow once it exists");
      return;
    }
    version = created.data;
  }
  const state = versionState(version);
  log(`Version ${version.attributes.versionString} ${version.id} (${state})`);
  if (!EDITABLE_VERSION_STATES.has(state)) {
    warn(`version ${version.attributes.versionString} is ${state}; its metadata can't be edited now`);
    return;
  }

  const vDiff = diffAttributes(version.attributes, versionAttrs);
  if (isEmpty(vDiff)) log("  copyright and release type: nothing to change");
  else await api.patch(`/v1/appStoreVersions/${version.id}`, { data: { type: "appStoreVersions", id: version.id, attributes: vDiff } }, { label: Object.keys(vDiff).join(", ") });

  // Listing text
  const desired = {
    description: listing.description,
    keywords: listing.keywords,
    promotionalText: listing.promotionalText,
    supportUrl: VERSION_INFO.supportUrl,
    marketingUrl: VERSION_INFO.marketingUrl,
  };
  if (listing.whatsNew) desired.whatsNew = listing.whatsNew;
  const locs = await api.getAll(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`, { "filter[locale]": LOCALE });
  const loc = locs.data.find((l) => l.attributes?.locale === LOCALE);
  if (!loc) {
    await api.post(
      "/v1/appStoreVersionLocalizations",
      { data: { type: "appStoreVersionLocalizations", attributes: { locale: LOCALE, ...desired }, relationships: { appStoreVersion: ref("appStoreVersions", version.id) } } },
      { label: `${LOCALE} listing` },
    );
  } else {
    const diff = diffAttributes(loc.attributes, desired);
    if (isEmpty(diff)) log(`  ${LOCALE} listing: nothing to change`);
    else await api.patch(`/v1/appStoreVersionLocalizations/${loc.id}`, { data: { type: "appStoreVersionLocalizations", id: loc.id, attributes: diff } }, { label: `${LOCALE} ${Object.keys(diff).join(", ")}` });
  }

  // App Review details
  /** @type {Record<string, any>} */
  const review = { ...REVIEW_CONTACT, notes: listing.reviewNotes };
  if (env.ASC_CONTACT_PHONE?.trim()) review.contactPhone = env.ASC_CONTACT_PHONE.trim();
  else warn("ASC_CONTACT_PHONE is not set; the review contact phone is left as it is (App Review requires one)");
  const detail = await api.getOrNull(`/v1/appStoreVersions/${version.id}/appStoreReviewDetail`);
  if (!detail) {
    await api.post(
      "/v1/appStoreReviewDetails",
      { data: { type: "appStoreReviewDetails", attributes: review, relationships: { appStoreVersion: ref("appStoreVersions", version.id) } } },
      { label: "review contact and notes" },
    );
  } else {
    const diff = diffAttributes(detail.data.attributes, review);
    if (isEmpty(diff)) log("  review details: nothing to change");
    // Field names only: the phone number is personal, so it isn't printed.
    else await api.patch(`/v1/appStoreReviewDetails/${detail.data.id}`, { data: { type: "appStoreReviewDetails", id: detail.data.id, attributes: diff } }, { label: Object.keys(diff).join(", ") });
  }
}

async function priceSteps({ api, log }, app) {
  log("Price");
  const points = await api.getAll(`/v1/apps/${app.id}/appPricePoints`, { "filter[territory]": BASE_TERRITORY });
  const free = findPricePoint(points.data, 0);
  if (!free) throw new Error(`No free price point for ${BASE_TERRITORY}`);

  const schedule = await api.getOrNull(`/v1/apps/${app.id}/appPriceSchedule`, { include: "baseTerritory" });
  if (schedule) {
    const base = relId(schedule.data, "baseTerritory");
    const manual = await api.getAll(`/v1/appPriceSchedules/${schedule.data.id}/manualPrices`, { include: "appPricePoint", "filter[territory]": BASE_TERRITORY });
    const inc = indexIncluded(manual.included);
    const t = today();
    const isFreeNow = manual.data.some((p) => {
      const current = (!p.attributes?.startDate || p.attributes.startDate <= t) && (!p.attributes?.endDate || p.attributes.endDate > t);
      const pid = relId(p, "appPricePoint");
      const price = inc.get(`appPricePoints:${pid}`)?.attributes?.customerPrice;
      return current && (pid === free.id || Number(price) === 0);
    });
    if (base === BASE_TERRITORY && isFreeNow) {
      log(`  free, base territory ${BASE_TERRITORY}: nothing to change`);
      return;
    }
  }
  await api.post(
    "/v1/appPriceSchedules",
    {
      data: {
        type: "appPriceSchedules",
        relationships: {
          app: ref("apps", app.id),
          baseTerritory: ref("territories", BASE_TERRITORY),
          manualPrices: { data: [{ type: "appPrices", id: "${price1}" }] },
        },
      },
      included: [{ type: "appPrices", id: "${price1}", attributes: { startDate: null }, relationships: { appPricePoint: ref("appPricePoints", free.id) } }],
    },
    { label: `free, base ${BASE_TERRITORY}` },
  );
}

async function availabilitySteps({ api, log, warn }, app) {
  log("Availability");
  const territories = await allTerritories(api);
  const current = await api.getOrNull(`/v1/apps/${app.id}/appAvailabilityV2`);
  let state = null;
  if (current) {
    const ta = await api.getAll(`/v2/appAvailabilities/${current.data.id}/territoryAvailabilities`, { include: "territory" });
    state = {
      availableInNewTerritories: current.data.attributes?.availableInNewTerritories,
      territories: ta.data.map((t) => ({ id: t.id, territory: relId(t, "territory"), available: !!t.attributes?.available })),
    };
  }
  const plan = planAppAvailability(territories, state);
  if (plan.action === "keep") {
    log(`  all ${territories.length} territories: nothing to change`);
  } else if (plan.action === "create") {
    // Inline-created territoryAvailabilities, one per territory, all available now.
    await api.post(
      "/v2/appAvailabilities",
      {
        data: {
          type: "appAvailabilities",
          attributes: { availableInNewTerritories: true },
          relationships: {
            app: ref("apps", app.id),
            territoryAvailabilities: { data: territories.map((t) => ({ type: "territoryAvailabilities", id: `\${${t}}` })) },
          },
        },
        included: territories.map((t) => ({
          type: "territoryAvailabilities",
          id: `\${${t}}`,
          attributes: { available: true, releaseDate: null, preOrderEnabled: false },
          relationships: { territory: ref("territories", t) },
        })),
      },
      { label: `${territories.length} territories, new territories on` },
    );
  } else {
    for (const id of plan.enable) {
      await api.patch(`/v1/territoryAvailabilities/${id}`, { data: { type: "territoryAvailabilities", id, attributes: { available: true } } }, { quiet: true });
    }
    if (plan.enable.length) log(`  ${api.dryRun ? "[dry-run] would PATCH" : "PATCHed"} ${plan.enable.length} territoryAvailabilities to available`);
    if (plan.missing.length) warn(`territories missing from the availability record: ${plan.missing.join(", ")}; enable them in App Store Connect > Pricing and Availability`);
  }
  if (plan.newTerritoriesOff) warn("\"make available in new territories\" is off; the API can't change it after creation, use App Store Connect");
}
