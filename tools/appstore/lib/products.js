// Finds the purchase products and their latest metadata versions (read-only),
// for "submit" and "status".

import { IN_APP_PURCHASES, SUBSCRIPTION, SUBSCRIPTION_GROUP } from "./config.js";

const latest = (versions) => [...versions].sort((a, b) => (b.attributes?.version ?? 0) - (a.attributes?.version ?? 0))[0] ?? null;

/**
 * @returns {Promise<Array<{label: string, productState: string|null, versionType: string, itemRelationship: string, version: any|null, missing?: boolean}>>}
 */
export async function findProductVersions(api, appId) {
  const out = [];
  const iaps = await api.getAll(`/v1/apps/${appId}/inAppPurchasesV2`);
  for (const p of IN_APP_PURCHASES) {
    const iap = iaps.data.find((x) => x.attributes?.productId === p.productId);
    if (!iap) {
      out.push({ label: p.productId, productState: null, versionType: "inAppPurchaseVersions", itemRelationship: "inAppPurchaseVersion", version: null, missing: true });
      continue;
    }
    const versions = await api.getAll(`/v2/inAppPurchases/${iap.id}/versions`);
    out.push({ label: p.productId, productState: iap.attributes.state, versionType: "inAppPurchaseVersions", itemRelationship: "inAppPurchaseVersion", version: latest(versions.data) });
  }

  const groups = await api.getAll(`/v1/apps/${appId}/subscriptionGroups`, { "filter[referenceName]": SUBSCRIPTION_GROUP.referenceName });
  const group = groups.data.find((g) => g.attributes?.referenceName === SUBSCRIPTION_GROUP.referenceName);
  if (!group) {
    out.push({ label: `group "${SUBSCRIPTION_GROUP.referenceName}"`, productState: null, versionType: "subscriptionGroupVersions", itemRelationship: "subscriptionGroupVersion", version: null, missing: true });
    out.push({ label: SUBSCRIPTION.productId, productState: null, versionType: "subscriptionVersions", itemRelationship: "subscriptionVersion", version: null, missing: true });
    return out;
  }
  const gv = await api.getAll(`/v1/subscriptionGroups/${group.id}/versions`);
  out.push({ label: `group "${SUBSCRIPTION_GROUP.referenceName}"`, productState: null, versionType: "subscriptionGroupVersions", itemRelationship: "subscriptionGroupVersion", version: latest(gv.data) });

  const subs = await api.getAll(`/v1/subscriptionGroups/${group.id}/subscriptions`);
  const sub = subs.data.find((s) => s.attributes?.productId === SUBSCRIPTION.productId);
  if (!sub) {
    out.push({ label: SUBSCRIPTION.productId, productState: null, versionType: "subscriptionVersions", itemRelationship: "subscriptionVersion", version: null, missing: true });
    return out;
  }
  const sv = await api.getAll(`/v1/subscriptions/${sub.id}/versions`);
  out.push({ label: SUBSCRIPTION.productId, productState: sub.attributes.state, versionType: "subscriptionVersions", itemRelationship: "subscriptionVersion", version: latest(sv.data) });
  return out;
}
