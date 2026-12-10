// bundle-ids: make sure the App IDs exist and have the capabilities the app uses.
// https://developer.apple.com/documentation/appstoreconnectapi/bundle-ids
// https://developer.apple.com/documentation/appstoreconnectapi/bundle-id-capabilities

import { AscError, ref } from "../lib/client.js";
import { BUNDLE_IDS, PLATFORM } from "../lib/config.js";
import { missingCapabilities } from "../lib/plan.js";

export async function bundleIds({ api, log, warn }) {
  for (const want of BUNDLE_IDS) {
    log(`Bundle ID ${want.identifier}`);
    // filter[identifier] is not an exact match (it also returns ids that start the same), so check here.
    const { data } = await api.getAll("/v1/bundleIds", { "filter[identifier]": want.identifier });
    let bundle = data.find((b) => b.attributes?.identifier === want.identifier);

    if (!bundle) {
      const created = await api.post(
        "/v1/bundleIds",
        { data: { type: "bundleIds", attributes: { identifier: want.identifier, name: want.name, platform: PLATFORM } } },
        { label: `bundleIds ${want.identifier}` },
      );
      if (!created) {
        log(`  (dry-run) would then enable: ${want.capabilities.map((c) => c.type).join(", ")}`);
        continue;
      }
      bundle = created.data;
    } else {
      log(`  exists: id=${bundle.id} platform=${bundle.attributes.platform}`);
      if (bundle.attributes.name !== want.name) {
        await api.patch(`/v1/bundleIds/${bundle.id}`, { data: { type: "bundleIds", id: bundle.id, attributes: { name: want.name } } }, { label: "name" });
      }
    }

    const caps = await api.getAll(`/v1/bundleIds/${bundle.id}/bundleIdCapabilities`, { limit: null });
    const missing = missingCapabilities(caps.data, want.capabilities);
    const have = caps.data.map((c) => c.attributes?.capabilityType).join(", ") || "(none)";
    log(`  capabilities now: ${have}`);
    for (const cap of missing) {
      try {
        await api.post(
          "/v1/bundleIdCapabilities",
          {
            data: {
              type: "bundleIdCapabilities",
              attributes: { capabilityType: cap.type, ...(cap.settings ? { settings: cap.settings } : {}) },
              relationships: { bundleId: ref("bundleIds", bundle.id) },
            },
          },
          { label: cap.type },
        );
      } catch (e) {
        if (cap.optional && e instanceof AscError) {
          warn(`${cap.type} on ${want.identifier} was not enabled (HTTP ${e.status}). It is usually on by default; check in the developer portal.`);
          continue;
        }
        throw e;
      }
    }
    if (!missing.length) log("  capabilities: nothing to change");
  }
  log("");
  log("App Group identifiers (group.in.co.trainy.app) can't be created or assigned through this API.");
  log("Create the group in the developer portal (Identifiers > App Groups) and assign it to both App IDs,");
  log("or let Xcode automatic signing do it.");
}
