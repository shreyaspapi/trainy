// Attach the build and submit only the app version for review.
//
// Endpoints (spec 4.6.1):
//   GET  /v1/builds?filter[app]=...&filter[preReleaseVersion.version]=...
//   PATCH /v1/builds/{id}                                   usesNonExemptEncryption
//   PATCH /v1/appStoreVersions/{id}/relationships/build
//   POST /v1/reviewSubmissions, POST /v1/reviewSubmissionItems, PATCH /v1/reviewSubmissions/{id} {submitted: true}
//     https://developer.apple.com/documentation/appstoreconnectapi/review-submissions

import { ref } from "../lib/client.js";
import { PLATFORM } from "../lib/config.js";
import { findApp, findVersion, UserError, versionState } from "../lib/app.js";
import { pickBuild } from "../lib/plan.js";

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

  // 2. Review submission: reuse an unsubmitted draft, or a rejected one (UNRESOLVED_ISSUES)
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
      log(`  (dry-run) would add: appStoreVersion ${version.id}`);
      log(opts.draft ? "  (dry-run) then stop: --draft leaves the submission unsubmitted" : "  (dry-run) then PATCH /v1/reviewSubmissions/{id} submitted=true");
      return;
    }
    submission = created.data;
  }

  const items = await api.getAll(`/v1/reviewSubmissions/${submission.id}/items`, {
    include: "appStoreVersion,inAppPurchaseVersion,subscriptionVersion,subscriptionGroupVersion",
  });
  for (const item of items.data) {
    const rel = item.relationships ?? {};
    if (rel.inAppPurchaseVersion?.data || rel.subscriptionVersion?.data || rel.subscriptionGroupVersion?.data) {
      throw new UserError(`Remove paid products from draft ${submission.id} before submitting this free release.`);
    }
  }
  if (items.data.some((item) => item.relationships?.appStoreVersion?.data?.id === version.id)) {
    log(`  app version ${opts.version} already in the submission`);
  } else {
    await api.post(
      "/v1/reviewSubmissionItems",
      { data: { type: "reviewSubmissionItems", relationships: {
        reviewSubmission: ref("reviewSubmissions", submission.id),
        appStoreVersion: ref("appStoreVersions", version.id),
      } } },
      { label: `app version ${opts.version}` },
    );
  }

  if (opts.draft) {
    log(`Draft review submission ${submission.id} is ready; not submitted because of --draft.`);
    return;
  }
  const done = await api.patch(`/v1/reviewSubmissions/${submission.id}`, { data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } } }, { label: "submitted=true" });
  log(`Review submission ${submission.id}: ${done?.data?.attributes?.state ?? "(dry-run)"}`);
}
