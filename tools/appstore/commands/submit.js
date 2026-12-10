// submit: attach the build, then send the version and the purchases to App Review
// in one review submission.
//
// Endpoints (spec 4.6.1):
//   GET  /v1/builds?filter[app]=...&filter[preReleaseVersion.version]=...
//   PATCH /v1/builds/{id}                                   usesNonExemptEncryption
//   PATCH /v1/appStoreVersions/{id}/relationships/build
//   POST /v1/reviewSubmissions, POST /v1/reviewSubmissionItems, PATCH /v1/reviewSubmissions/{id} {submitted: true}
//     https://developer.apple.com/documentation/appstoreconnectapi/review-submissions
//   Purchases go in as reviewSubmissionItems with an inAppPurchaseVersion, subscriptionVersion or
//   subscriptionGroupVersion relationship (4.4.1+; inAppPurchaseSubmissions and subscriptionSubmissions
//   are the deprecated path).
//     https://developer.apple.com/documentation/appstoreconnectapi/migrating-in-app-purchase-metadata-to-v2
//
// Apple's "Managing In-App Purchases" page says a FIRST In-App Purchase has to go
// with an app binary submission through appstoreconnect.apple.com, and that the
// review submission API calls don't apply to it. We still try to add the purchases
// to the same submission as the version. If Apple refuses, we stop before
// submitting and print what to do in the web UI.

import { AscError, ref } from "../lib/client.js";
import { PLATFORM } from "../lib/config.js";
import { findApp, findVersion, UserError, versionState } from "../lib/app.js";
import { pickBuild } from "../lib/plan.js";
import { findProductVersions } from "../lib/products.js";

const OPEN_VERSION_STATES = new Set(["PREPARE_FOR_SUBMISSION", "READY_FOR_REVIEW", "REJECTED", "METADATA_REJECTED", "DEVELOPER_REJECTED"]);

export async function submit({ api, log, warn, opts }) {
  const app = await findApp(api);
  const version = await findVersion(api, app.id, opts.version);
  log(`Version ${opts.version} ${version.id} (${versionState(version)})`);

  // 0. Stop early if something is already in review or the version is locked.
  const subs = await api.getAll("/v1/reviewSubmissions", { "filter[app]": app.id, "filter[platform]": PLATFORM });
  const active = subs.data.find((s) => ["WAITING_FOR_REVIEW", "IN_REVIEW"].includes(s.attributes?.state));
  if (active) {
    log(`Review submission ${active.id} is already ${active.attributes.state}; nothing to submit.`);
    return;
  }
  if (!OPEN_VERSION_STATES.has(versionState(version))) {
    log(`Version is ${versionState(version)}; nothing to submit.`);
    return;
  }

  // 1. Build
  const builds = await api.getAll("/v1/builds", {
    "filter[app]": app.id,
    "filter[preReleaseVersion.version]": opts.version,
    "filter[preReleaseVersion.platform]": PLATFORM,
    sort: "-uploadedDate",
    limit: 50,
  });
  const build = pickBuild(builds.data, opts.build);
  if (!build) {
    const seen = builds.data.slice(0, 5).map((b) => `${b.attributes.version}:${b.attributes.processingState}`).join(", ") || "none";
    throw new UserError(`No ${opts.build ? `build ${opts.build}` : "VALID build"} for version ${opts.version} (recent: ${seen}). Wait for processing; "status" shows it.`);
  }
  if (build.attributes.processingState !== "VALID") throw new UserError(`Build ${build.attributes.version} is ${build.attributes.processingState}, not VALID yet`);
  log(`Build ${build.attributes.version} ${build.id} (${build.attributes.processingState}, uploaded ${build.attributes.uploadedDate})`);

  if (build.attributes.usesNonExemptEncryption === null || build.attributes.usesNonExemptEncryption === undefined) {
    await api.patch(`/v1/builds/${build.id}`, { data: { type: "builds", id: build.id, attributes: { usesNonExemptEncryption: false } } }, { label: "usesNonExemptEncryption=false" });
  } else if (build.attributes.usesNonExemptEncryption) {
    warn("this build declares non-exempt encryption; App Review will need export compliance documents");
  }

  const attached = await api.getOrNull(`/v1/appStoreVersions/${version.id}/build`);
  if (attached?.data?.id === build.id) log("  build already attached to the version");
  else await api.patch(`/v1/appStoreVersions/${version.id}/relationships/build`, ref("builds", build.id), { label: `attach build ${build.attributes.version}` });

  // 2. Purchases to include (none with --version-only, which doesn't look them up at all)
  const productItems = [];
  if (opts["version-only"]) log("  --version-only: purchases are left out");
  else {
    for (const p of await findProductVersions(api, app.id)) {
      const vs = p.version?.attributes?.state ?? "none";
      if (p.missing) warn(`${p.label} doesn't exist; run "iap" first`);
      else if (!p.version) warn(`${p.label} has no metadata version; run "iap" first`);
      else if (vs === "PREPARE_FOR_SUBMISSION" || vs === "READY_FOR_REVIEW") productItems.push(p);
      else log(`  ${p.label}: metadata version is ${vs}, not adding`);
      if (p.productState === "MISSING_METADATA") warn(`${p.label} is MISSING_METADATA (price, availability, localization or review screenshot); App Review will refuse it`);
    }
  }

  // 3. Review submission: reuse an unsubmitted draft, or a rejected one (UNRESOLVED_ISSUES)
  //    which is resubmitted after the fixes.
  let submission = subs.data.find((s) => s.attributes?.state === "READY_FOR_REVIEW") ?? subs.data.find((s) => s.attributes?.state === "UNRESOLVED_ISSUES");
  if (submission) log(`Reusing review submission ${submission.id} (${submission.attributes.state})`);
  else {
    const created = await api.post(
      "/v1/reviewSubmissions",
      { data: { type: "reviewSubmissions", attributes: { platform: PLATFORM }, relationships: { app: ref("apps", app.id) } } },
      { label: "draft" },
    );
    if (!created) {
      log(`  (dry-run) would add: appStoreVersion ${version.id}${productItems.map((p) => `, ${p.itemRelationship} ${p.version.id} (${p.label})`).join("")}`);
      log(opts.draft ? "  (dry-run) then stop: --draft leaves the submission unsubmitted" : "  (dry-run) then PATCH /v1/reviewSubmissions/{id} submitted=true");
      return;
    }
    submission = created.data;
  }

  const items = await api.getAll(`/v1/reviewSubmissions/${submission.id}/items`, {
    include: "appStoreVersion,inAppPurchaseVersion,subscriptionVersion,subscriptionGroupVersion",
  });
  const present = new Set();
  for (const it of items.data) {
    for (const [k, r] of Object.entries(it.relationships ?? {})) if (/** @type {any} */ (r)?.data?.id) present.add(`${k}:${/** @type {any} */ (r).data.id}`);
  }

  async function addItem(relName, type, id, label) {
    if (present.has(`${relName}:${id}`)) {
      log(`  ${label}: already in the submission`);
      return null;
    }
    try {
      await api.post(
        "/v1/reviewSubmissionItems",
        { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: ref("reviewSubmissions", submission.id), [relName]: ref(type, id) } } },
        { label },
      );
      return null;
    } catch (e) {
      if (e instanceof AscError) return { label, error: e };
      throw e;
    }
  }

  const versionFailure = await addItem("appStoreVersion", "appStoreVersions", version.id, `app version ${opts.version}`);
  if (versionFailure) throw versionFailure.error;

  const failures = [];
  for (const p of productItems) {
    const f = await addItem(p.itemRelationship, p.versionType, p.version.id, p.label);
    if (f) failures.push(f);
  }

  if (failures.length) {
    warn("App Store Connect refused to add some purchases to the review submission:");
    for (const f of failures) {
      log(`  ${f.label}:`);
      for (const e of f.error.errors) log(`    ${e.code}: ${e.detail ?? e.title ?? ""}`);
    }
    log("");
    log(`Not submitted. Draft review submission ${submission.id} holds the app version.`);
    log("Apple requires a first In-App Purchase to be submitted together with the app version in App Store Connect:");
    log("  1. Open each purchase (In-App Purchases, and Subscriptions > Trainy Pro > Season Ticket) and click Add for Review;");
    log("     choose the existing iOS submission draft, not a new submission.");
    log("  2. Open the draft (App Review > Submissions or the version page), check it lists the version and all purchases,");
    log("     then click Submit for Review.");
    log("Or run submit --version-only to send the version alone (the purchases then can't be reviewed with it).");
    return 2;
  }

  if (opts.draft) {
    log(`Draft review submission ${submission.id} is ready; not submitted because of --draft.`);
    return;
  }
  const done = await api.patch(`/v1/reviewSubmissions/${submission.id}`, { data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } } }, { label: "submitted=true" });
  log(`Review submission ${submission.id}: ${done?.data?.attributes?.state ?? "(dry-run)"}`);
}
