// check: read-only overview of the app record.

import { AscError } from "../lib/client.js";
import { findApp, listVersions, versionState } from "../lib/app.js";

/** Runs a read and, if Apple refuses it, prints the error instead of stopping. */
async function tryRead(log, label, fn) {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof AscError)) throw e;
    log(`  ${label}: could not read (HTTP ${e.status})`);
    for (const err of e.errors) log(`    ${err.code}: ${err.detail ?? err.title ?? ""}`);
    if (e.isAgreementProblem) {
      log("    This looks like an agreements problem: accept the latest agreements (and the Paid Apps agreement) in App Store Connect > Business.");
    }
    return null;
  }
}

export async function check({ api, log }) {
  const app = await findApp(api);
  const a = app.attributes;
  log(`App ${app.id}`);
  log(`  name:             ${a.name}`);
  log(`  bundle id:        ${a.bundleId}`);
  log(`  sku:              ${a.sku}`);
  log(`  primary locale:   ${a.primaryLocale}`);
  log(`  content rights:   ${a.contentRightsDeclaration ?? "(not set)"}`);

  const versions = await tryRead(log, "versions", () => listVersions(api, app.id));
  log("Versions (iOS):");
  if (versions && !versions.length) log("  (none)");
  for (const v of versions ?? []) {
    log(`  ${v.attributes.versionString}  ${versionState(v)}  release=${v.attributes.releaseType ?? "-"}  id=${v.id}`);
  }

  log("In-App Purchases:");
  const iaps = await tryRead(log, "inAppPurchasesV2", () => api.getAll(`/v1/apps/${app.id}/inAppPurchasesV2`));
  if (iaps && !iaps.data.length) log("  (none)");
  for (const p of iaps?.data ?? []) {
    log(`  ${p.attributes.productId}  ${p.attributes.inAppPurchaseType}  ${p.attributes.state}  id=${p.id}`);
  }

  log("Subscription groups:");
  const groups = await tryRead(log, "subscriptionGroups", () =>
    api.getAll(`/v1/apps/${app.id}/subscriptionGroups`, { include: "subscriptions", limit: 50 }),
  );
  if (groups && !groups.data.length) log("  (none)");
  const included = new Map((groups?.included ?? []).map((r) => [`${r.type}:${r.id}`, r]));
  for (const g of groups?.data ?? []) {
    log(`  ${g.attributes.referenceName}  id=${g.id}`);
    for (const s of g.relationships?.subscriptions?.data ?? []) {
      const sub = included.get(`subscriptions:${s.id}`);
      log(`    ${sub?.attributes?.productId ?? s.id}  ${sub?.attributes?.subscriptionPeriod ?? ""}  ${sub?.attributes?.state ?? ""}  id=${s.id}`);
    }
  }

  log("Review submissions:");
  const subs = await tryRead(log, "reviewSubmissions", () => api.getAll("/v1/reviewSubmissions", { "filter[app]": app.id, limit: 20 }));
  if (subs && !subs.data.length) log("  (none)");
  for (const s of subs?.data ?? []) log(`  ${s.attributes.platform}  ${s.attributes.state}  submitted=${s.attributes.submittedDate ?? "-"}  id=${s.id}`);

  // Agreements have no API resource; a missing or expired agreement only shows
  // up as an error code on other calls (printed above if it happened).
  await tryRead(log, "price points (agreement check)", async () => {
    await api.get(`/v1/apps/${app.id}/appPricePoints`, { "filter[territory]": "IND", limit: 1 });
    log("Agreements: no agreement error from the reads above. The API can't show agreement status itself;");
    log("  paid In-App Purchases still need the Paid Apps agreement, tax and banking under Business in App Store Connect.");
  });
}
