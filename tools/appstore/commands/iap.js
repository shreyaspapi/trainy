// iap: the two one-time purchases and the yearly subscription.
//
// Endpoints (App Store Connect API 4.6.1):
//   In-App Purchases      https://developer.apple.com/documentation/appstoreconnectapi/managing-in-app-purchases
//     POST/PATCH /v2/inAppPurchases, GET /v1/apps/{id}/inAppPurchasesV2
//     GET /v2/inAppPurchases/{id}/pricePoints?filter[territory]=IND, POST /v1/inAppPurchasePriceSchedules
//       (base territory IND with one manual price; Apple equalizes the other territories automatically)
//     POST /v1/inAppPurchaseAvailabilities (availableInNewTerritories + availableTerritories)
//     POST /v1/inAppPurchaseAppStoreReviewScreenshots (reserve, PUT, PATCH uploaded+checksum)
//   Metadata versions (4.4.1+) https://developer.apple.com/documentation/appstoreconnectapi/migrating-in-app-purchase-metadata-to-v2
//     POST /v1/inAppPurchaseVersions, POST /v2/inAppPurchaseLocalizations (relationship "version")
//     POST /v1/subscriptionVersions, POST /v2/subscriptionLocalizations
//     POST /v1/subscriptionGroupVersions, POST /v2/subscriptionGroupLocalizations
//   Subscriptions https://developer.apple.com/documentation/appstoreconnectapi/managing-auto-renewable-subscriptions
//     POST /v1/subscriptionGroups, POST /v1/subscriptions
//     GET /v1/subscriptions/{id}/pricePoints?filter[territory]=IND
//     GET /v1/subscriptionPricePoints/{id}/equalizations  (the equivalent point in every other territory)
//     POST /v1/subscriptionPrices, once per territory (there is no bulk endpoint)
//     POST /v1/subscriptionAvailabilities, POST /v1/subscriptionAppStoreReviewScreenshots

import { ref, relId, indexIncluded } from "../lib/client.js";
import { BASE_TERRITORY, IAP_REVIEW_NOTE, IN_APP_PURCHASES, LOCALE, SUBSCRIPTION, SUBSCRIPTION_GROUP } from "../lib/config.js";
import { allTerritories, findApp, today, UserError } from "../lib/app.js";
import {
  availabilityComplete,
  currentPricesByTerritory,
  diffAttributes,
  findPricePoint,
  isEmpty,
  nearestPricePoints,
  planProductVersion,
  planTerritoryPrices,
} from "../lib/plan.js";
import { readAsset, uploadAsset } from "../lib/upload.js";
import { pngSize } from "../lib/png.js";

export async function iap({ api, log, warn, opts }) {
  const app = await findApp(api);
  const territories = await allTerritories(api);
  log(`App ${app.id}; ${territories.length} territories`);

  let shot = null;
  if (opts["review-shot"]) {
    shot = await readAsset(opts["review-shot"]);
    const { width, height } = pngSize(shot.bytes);
    log(`Review screenshot ${shot.fileName}: ${width}x${height}, md5 ${shot.md5}`);
  }
  const ctx = { api, log, warn, territories, shot };

  for (const product of IN_APP_PURCHASES) {
    log("");
    log(`In-App Purchase ${product.productId} (${product.type}, INR ${product.priceInr})`);
    const iap = await ensureIapRecord(ctx, app.id, product);
    if (!iap) {
      log("  (dry-run) price, availability, localization and review screenshot follow once it exists");
      continue;
    }
    await ensureAvailability(ctx, {
      getPath: `/v2/inAppPurchases/${iap.id}/inAppPurchaseAvailability`,
      territoriesPath: (id) => `/v1/inAppPurchaseAvailabilities/${id}/availableTerritories`,
      createPath: "/v1/inAppPurchaseAvailabilities",
      type: "inAppPurchaseAvailabilities",
      owner: ["inAppPurchase", "inAppPurchases", iap.id],
    });
    await ensureIapPrice(ctx, iap.id, product.priceInr);
    await ensureVersionedLocalization(ctx, {
      label: product.productId,
      versionsPath: `/v2/inAppPurchases/${iap.id}/versions`,
      versionCreate: ["/v1/inAppPurchaseVersions", "inAppPurchaseVersions", "inAppPurchase", "inAppPurchases", iap.id],
      localizationsPath: (vid) => `/v1/inAppPurchaseVersions/${vid}/localizations`,
      localization: ["/v2/inAppPurchaseLocalizations", "inAppPurchaseLocalizations"],
      desired: { name: product.displayName, description: product.description },
    });
    await ensureReviewScreenshot(ctx, {
      getPath: `/v2/inAppPurchases/${iap.id}/appStoreReviewScreenshot`,
      createPath: "/v1/inAppPurchaseAppStoreReviewScreenshots",
      type: "inAppPurchaseAppStoreReviewScreenshots",
      owner: ["inAppPurchaseV2", "inAppPurchases", iap.id],
    });
  }

  log("");
  log(`Subscription group "${SUBSCRIPTION_GROUP.referenceName}"`);
  const group = await ensureSubscriptionGroup(ctx, app.id);
  if (!group) {
    log("  (dry-run) the group's localization and the subscription follow once it exists");
    return;
  }
  await ensureVersionedLocalization(ctx, {
    label: `group ${SUBSCRIPTION_GROUP.referenceName}`,
    versionsPath: `/v1/subscriptionGroups/${group.id}/versions`,
    versionCreate: ["/v1/subscriptionGroupVersions", "subscriptionGroupVersions", "subscriptionGroup", "subscriptionGroups", group.id],
    localizationsPath: (vid) => `/v1/subscriptionGroupVersions/${vid}/localizations`,
    localization: ["/v2/subscriptionGroupLocalizations", "subscriptionGroupLocalizations"],
    desired: { name: SUBSCRIPTION_GROUP.displayName },
  });

  log("");
  log(`Subscription ${SUBSCRIPTION.productId} (${SUBSCRIPTION.period}, INR ${SUBSCRIPTION.priceInr})`);
  const sub = await ensureSubscription(ctx, group.id);
  if (!sub) {
    log("  (dry-run) availability, prices, localization and review screenshot follow once it exists");
    return;
  }
  await ensureAvailability(ctx, {
    getPath: `/v1/subscriptions/${sub.id}/subscriptionAvailability`,
    territoriesPath: (id) => `/v1/subscriptionAvailabilities/${id}/availableTerritories`,
    createPath: "/v1/subscriptionAvailabilities",
    type: "subscriptionAvailabilities",
    owner: ["subscription", "subscriptions", sub.id],
  });
  await ensureSubscriptionPrices(ctx, sub.id, SUBSCRIPTION.priceInr);
  await ensureVersionedLocalization(ctx, {
    label: SUBSCRIPTION.productId,
    versionsPath: `/v1/subscriptions/${sub.id}/versions`,
    versionCreate: ["/v1/subscriptionVersions", "subscriptionVersions", "subscription", "subscriptions", sub.id],
    localizationsPath: (vid) => `/v1/subscriptionVersions/${vid}/localizations`,
    localization: ["/v2/subscriptionLocalizations", "subscriptionLocalizations"],
    desired: { name: SUBSCRIPTION.displayName, description: SUBSCRIPTION.description },
  });
  await ensureReviewScreenshot(ctx, {
    getPath: `/v1/subscriptions/${sub.id}/appStoreReviewScreenshot`,
    createPath: "/v1/subscriptionAppStoreReviewScreenshots",
    type: "subscriptionAppStoreReviewScreenshots",
    owner: ["subscription", "subscriptions", sub.id],
  });

  log("");
  log("Family Sharing is off for all three (familySharable=false; consumables can't be shared anyway).");
  log("Content hosting is read-only in the API and off unless turned on in App Store Connect.");
}

async function ensureIapRecord({ api, log, warn }, appId, product) {
  const { data } = await api.getAll(`/v1/apps/${appId}/inAppPurchasesV2`, { "filter[productId]": product.productId });
  const existing = data.find((p) => p.attributes?.productId === product.productId);
  // familySharable is only settable on non-consumables and subscriptions.
  const desired = {
    name: product.referenceName,
    reviewNote: IAP_REVIEW_NOTE,
    ...(product.type === "CONSUMABLE" ? {} : { familySharable: false }),
  };
  if (!existing) {
    const created = await api.post(
      "/v2/inAppPurchases",
      {
        data: {
          type: "inAppPurchases",
          attributes: { ...desired, productId: product.productId, inAppPurchaseType: product.type },
          relationships: { app: ref("apps", appId) },
        },
      },
      { label: `inAppPurchases ${product.productId}` },
    );
    if (created) log(`  created id=${created.data.id} state=${created.data.attributes.state}`);
    return created?.data ?? null;
  }
  log(`  exists: id=${existing.id} state=${existing.attributes.state}`);
  if (existing.attributes.inAppPurchaseType !== product.type) {
    throw new UserError(`${product.productId} is ${existing.attributes.inAppPurchaseType}, expected ${product.type}. The type can't be changed; delete it in App Store Connect or use another product ID.`);
  }
  if (existing.attributes.contentHosting) warn(`${product.productId} has content hosting on; turn it off in App Store Connect.`);
  const diff = diffAttributes(existing.attributes, desired);
  if (!isEmpty(diff)) {
    await api.patch(`/v2/inAppPurchases/${existing.id}`, { data: { type: "inAppPurchases", id: existing.id, attributes: diff } }, { label: Object.keys(diff).join(", ") });
  }
  return existing;
}

async function ensureAvailability({ api, log, territories }, { getPath, territoriesPath, createPath, type, owner }) {
  const current = await api.getOrNull(getPath);
  if (current) {
    const ids = (await api.getAll(territoriesPath(current.data.id))).data.map((t) => t.id);
    if (availabilityComplete(territories, current.data.attributes?.availableInNewTerritories, ids)) {
      log(`  availability: all ${ids.length} territories and new ones, nothing to change`);
      return;
    }
    log(`  availability: ${ids.length}/${territories.length} territories, new=${current.data.attributes?.availableInNewTerritories}; replacing`);
  }
  const [relName, relType, relIdValue] = owner;
  // Creating an availability replaces the previous one.
  await api.post(
    createPath,
    {
      data: {
        type,
        attributes: { availableInNewTerritories: true },
        relationships: {
          [relName]: ref(relType, relIdValue),
          availableTerritories: { data: territories.map((id) => ({ type: "territories", id })) },
        },
      },
    },
    { label: `${type} (${territories.length} territories)` },
  );
}

async function ensureIapPrice({ api, log, warn }, iapId, amount) {
  const points = await api.getAll(`/v2/inAppPurchases/${iapId}/pricePoints`, { "filter[territory]": BASE_TERRITORY, limit: 8000 });
  const point = findPricePoint(points.data, amount);
  if (!point) {
    throw new UserError(`No ${BASE_TERRITORY} price point of ${amount}. Nearest: ${nearestPricePoints(points.data, amount).join(", ")}`);
  }

  const schedule = await api.getOrNull(`/v2/inAppPurchases/${iapId}/iapPriceSchedule`, { include: "baseTerritory" });
  if (schedule) {
    const base = relId(schedule.data, "baseTerritory");
    const manual = await api.getAll(`/v1/inAppPurchasePriceSchedules/${schedule.data.id}/manualPrices`, {
      include: "inAppPurchasePricePoint,territory",
      "filter[territory]": BASE_TERRITORY,
    });
    const inc = indexIncluded(manual.included);
    const t = today();
    const current = manual.data.filter((p) => (!p.attributes?.startDate || p.attributes.startDate <= t) && (!p.attributes?.endDate || p.attributes.endDate > t));
    const matches = current.some((p) => {
      const pid = relId(p, "inAppPurchasePricePoint");
      const price = inc.get(`inAppPurchasePricePoints:${pid}`)?.attributes?.customerPrice;
      return pid === point.id || (price !== undefined && Math.abs(Number(price) - amount) < 1e-6);
    });
    if (base === BASE_TERRITORY && matches) {
      log(`  price: INR ${point.attributes.customerPrice} in ${BASE_TERRITORY} (base), nothing to change`);
      return;
    }
    if (current.length) warn(`price schedule for ${iapId} differs (base ${base}); replacing it with INR ${amount} from today`);
  }
  await api.post(
    "/v1/inAppPurchasePriceSchedules",
    {
      data: {
        type: "inAppPurchasePriceSchedules",
        relationships: {
          inAppPurchase: ref("inAppPurchases", iapId),
          baseTerritory: ref("territories", BASE_TERRITORY),
          manualPrices: { data: [{ type: "inAppPurchasePrices", id: "${price1}" }] },
        },
      },
      included: [
        {
          type: "inAppPurchasePrices",
          id: "${price1}",
          attributes: { startDate: null },
          relationships: {
            inAppPurchaseV2: ref("inAppPurchases", iapId),
            inAppPurchasePricePoint: ref("inAppPurchasePricePoints", point.id),
          },
        },
      ],
    },
    { label: `base ${BASE_TERRITORY} INR ${point.attributes.customerPrice} (other territories equalized by Apple)` },
  );
}

async function ensureSubscriptionGroup({ api, log }, appId) {
  const { data } = await api.getAll(`/v1/apps/${appId}/subscriptionGroups`, { "filter[referenceName]": SUBSCRIPTION_GROUP.referenceName });
  const group = data.find((g) => g.attributes?.referenceName === SUBSCRIPTION_GROUP.referenceName);
  if (group) {
    log(`  exists: id=${group.id}`);
    return group;
  }
  const created = await api.post(
    "/v1/subscriptionGroups",
    { data: { type: "subscriptionGroups", attributes: { referenceName: SUBSCRIPTION_GROUP.referenceName }, relationships: { app: ref("apps", appId) } } },
    { label: `subscriptionGroups "${SUBSCRIPTION_GROUP.referenceName}"` },
  );
  return created?.data ?? null;
}

async function ensureSubscription({ api, log }, groupId) {
  const { data } = await api.getAll(`/v1/subscriptionGroups/${groupId}/subscriptions`);
  const existing = data.find((s) => s.attributes?.productId === SUBSCRIPTION.productId);
  const desired = {
    name: SUBSCRIPTION.referenceName,
    subscriptionPeriod: SUBSCRIPTION.period,
    groupLevel: SUBSCRIPTION.groupLevel,
    familySharable: false,
    reviewNote: IAP_REVIEW_NOTE,
  };
  if (!existing) {
    const created = await api.post(
      "/v1/subscriptions",
      {
        data: {
          type: "subscriptions",
          attributes: { ...desired, productId: SUBSCRIPTION.productId },
          relationships: { group: ref("subscriptionGroups", groupId) },
        },
      },
      { label: `subscriptions ${SUBSCRIPTION.productId}` },
    );
    if (created) log(`  created id=${created.data.id} state=${created.data.attributes.state}`);
    return created?.data ?? null;
  }
  log(`  exists: id=${existing.id} state=${existing.attributes.state}`);
  const diff = diffAttributes(existing.attributes, desired);
  if (!isEmpty(diff)) {
    await api.patch(`/v1/subscriptions/${existing.id}`, { data: { type: "subscriptions", id: existing.id, attributes: diff } }, { label: Object.keys(diff).join(", ") });
  }
  return existing;
}

async function ensureSubscriptionPrices({ api, log, warn }, subId, amount) {
  const points = await api.getAll(`/v1/subscriptions/${subId}/pricePoints`, { "filter[territory]": BASE_TERRITORY, limit: 8000 });
  const base = findPricePoint(points.data, amount);
  if (!base) {
    throw new UserError(`No ${BASE_TERRITORY} subscription price point of ${amount}. Nearest: ${nearestPricePoints(points.data, amount).join(", ")}`);
  }
  // The equalizations of the IND point are the equivalent points in every other territory.
  const eq = await api.getAll(`/v1/subscriptionPricePoints/${base.id}/equalizations`, { include: "territory", limit: 8000 });
  const wanted = new Map([[BASE_TERRITORY, base.id]]);
  for (const p of eq.data) {
    const t = relId(p, "territory");
    if (t && !wanted.has(t)) wanted.set(t, p.id);
  }
  const existing = await api.getAll(`/v1/subscriptions/${subId}/prices`, { include: "territory,subscriptionPricePoint" });
  const plan = planTerritoryPrices(wanted, currentPricesByTerritory(existing.data, today()));
  log(`  prices: ${wanted.size} territories from INR ${base.attributes.customerPrice}; ${plan.unchanged} set, ${plan.create.length} to add, ${plan.conflicts.length} different`);
  if (plan.conflicts.length) {
    warn(
      `${plan.conflicts.length} territories already have a different price (${plan.conflicts.slice(0, 5).map((c) => c.territory).join(", ")}${plan.conflicts.length > 5 ? ", ..." : ""}). ` +
        "Left unchanged: changing a live subscription price affects subscribers, so do it deliberately in App Store Connect.",
    );
  }
  let done = 0;
  for (const { territory, pointId } of plan.create) {
    await api.post(
      "/v1/subscriptionPrices",
      {
        data: {
          type: "subscriptionPrices",
          attributes: { startDate: null, preserveCurrentPrice: false },
          relationships: {
            subscription: ref("subscriptions", subId),
            subscriptionPricePoint: ref("subscriptionPricePoints", pointId),
            territory: ref("territories", territory),
          },
        },
      },
      { quiet: true },
    );
    done++;
    if (done % 25 === 0 || done === plan.create.length) log(`  ${api.dryRun ? "[dry-run] would POST" : "POST"} /v1/subscriptionPrices  ${done}/${plan.create.length}`);
  }
}

/**
 * Puts a localization on the product's metadata version (4.4.1 version model).
 * See planProductVersion for how the version is chosen.
 */
async function ensureVersionedLocalization({ api, log, warn }, { label, versionsPath, versionCreate, localizationsPath, localization, desired }) {
  const [locPath, locType] = localization;
  const versions = await api.getAll(versionsPath);
  const plan = planProductVersion(versions.data);

  async function applyOn(versionId) {
    const locs = await api.getAll(localizationsPath(versionId));
    const loc = locs.data.find((l) => l.attributes?.locale === LOCALE);
    if (!loc) {
      await api.post(
        locPath,
        { data: { type: locType, attributes: { locale: LOCALE, ...desired }, relationships: { version: ref(versionCreate[1], versionId) } } },
        { label: `${LOCALE} "${desired.name}"` },
      );
      return;
    }
    const diff = diffAttributes(loc.attributes, desired);
    if (isEmpty(diff)) log(`  ${LOCALE} localization: nothing to change`);
    else await api.patch(`${locPath}/${loc.id}`, { data: { type: locType, id: loc.id, attributes: diff } }, { label: `${LOCALE} ${Object.keys(diff).join(", ")}` });
  }

  if (plan.mode === "edit") {
    log(`  metadata version ${plan.id} (${plan.state})`);
    return applyOn(plan.id);
  }
  if (plan.mode === "locked" || plan.mode === "live") {
    const locs = await api.getAll(localizationsPath(plan.id));
    const loc = locs.data.find((l) => l.attributes?.locale === LOCALE);
    if (loc && isEmpty(diffAttributes(loc.attributes, desired))) {
      log(`  ${LOCALE} localization on version ${plan.id} (${plan.state}): nothing to change`);
      return;
    }
    if (plan.mode === "locked") {
      warn(`${label}: metadata version is ${plan.state}; localization differs but can't change until review finishes`);
      return;
    }
  }
  const [createPath, versionType, relName, ownerType, ownerId] = versionCreate;
  const created = await api.post(createPath, { data: { type: versionType, relationships: { [relName]: ref(ownerType, ownerId) } } }, { label: `${versionType} for ${label}` });
  if (!created) {
    log(`  (dry-run) would then set the ${LOCALE} localization "${desired.name}"`);
    return;
  }
  await applyOn(created.data.id);
}

async function ensureReviewScreenshot({ api, log, warn, shot }, { getPath, createPath, type, owner }) {
  const existing = await api.getOrNull(getPath);
  const attrs = existing?.data?.attributes;
  const state = attrs?.assetDeliveryState?.state;
  if (!shot) {
    if (existing) log(`  review screenshot: ${attrs.fileName} (${state})`);
    else warn(`no review screenshot for ${owner[2]}; pass --review-shot <png>. Review needs one.`);
    return;
  }
  if (existing && attrs?.sourceFileChecksum === shot.md5 && state === "COMPLETE") {
    log("  review screenshot: same file already uploaded, nothing to change");
    return;
  }
  if (existing) await api.del(`${createPath}/${existing.data.id}`, { label: "old review screenshot" });
  await uploadAsset(api, { type, createPath, relationship: owner, asset: shot, log });
}
