// status: build processing and review state (read-only).

import { indexIncluded, relId } from "../lib/client.js";
import { findApp, listVersions, versionState } from "../lib/app.js";
import { findProductVersions } from "../lib/products.js";

export async function status({ api, log }) {
  const app = await findApp(api);
  log(`App ${app.id} (${app.attributes.name})`);

  log("Builds (newest 10):");
  const builds = await api.get("/v1/builds", { "filter[app]": app.id, sort: "-uploadedDate", limit: 10, include: "preReleaseVersion" });
  const inc = indexIncluded(builds.included);
  if (!builds.data.length) log("  (none uploaded yet)");
  for (const b of builds.data) {
    const pre = inc.get(`preReleaseVersions:${relId(b, "preReleaseVersion")}`);
    const a = b.attributes;
    log(
      `  ${pre?.attributes?.version ?? "?"} (${a.version})  ${a.processingState}${a.expired ? " EXPIRED" : ""}  ` +
        `encryption=${a.usesNonExemptEncryption ?? "unset"}  uploaded ${a.uploadedDate}  id=${b.id}`,
    );
  }

  log("Versions:");
  for (const v of await listVersions(api, app.id)) {
    const build = await api.getOrNull(`/v1/appStoreVersions/${v.id}/build`);
    log(`  ${v.attributes.versionString}  ${versionState(v)}  build=${build?.data?.attributes?.version ?? "none"}  id=${v.id}`);
  }

  log("Review submissions:");
  const subs = await api.getAll("/v1/reviewSubmissions", { "filter[app]": app.id, limit: 20 });
  if (!subs.data.length) log("  (none)");
  for (const s of subs.data.slice(0, 5)) {
    log(`  ${s.id}  ${s.attributes.state}  submitted=${s.attributes.submittedDate ?? "-"}`);
    const items = await api.getAll(`/v1/reviewSubmissions/${s.id}/items`);
    for (const it of items.data) {
      const kinds = Object.entries(it.relationships ?? {})
        .filter(([, r]) => /** @type {any} */ (r)?.data?.id)
        .map(([k, r]) => `${k} ${/** @type {any} */ (r).data.id}`);
      log(`    item ${it.attributes?.state ?? "?"}  ${kinds.join(", ") || it.id}`);
    }
  }

  log("Purchases:");
  for (const p of await findProductVersions(api, app.id)) {
    if (p.missing) log(`  ${p.label}: not created`);
    else log(`  ${p.label}: ${p.productState ?? ""}${p.productState ? ", " : ""}metadata version ${p.version?.attributes?.version ?? "-"} ${p.version?.attributes?.state ?? "none"}`);
  }
}
