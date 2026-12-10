// screenshots: replace the en-US screenshot sets of the editable version with
// the PNGs in the design export folders, plus (optionally) the iOS 27 product
// page header and search results artwork.
//
// Endpoints (spec 4.6.1):
//   GET  /v1/appStoreVersionLocalizations/{id}/appScreenshotSets?filter[screenshotDisplayType]=...
//   POST /v1/appScreenshotSets
//   GET  /v1/appScreenshotSets/{id}/appScreenshots, DELETE /v1/appScreenshots/{id}
//   POST /v1/appScreenshots -> PUT parts -> PATCH {uploaded, sourceFileChecksum} -> poll assetDeliveryState
//   (new screenshots are uploaded before old ones are deleted; ones with the same checksum are kept)
//   PATCH /v1/appScreenshotSets/{id}/relationships/appScreenshots  (order)
// https://developer.apple.com/documentation/appstoreconnectapi/uploading-assets-to-app-store-connect

import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { ref } from "../lib/client.js";
import { LOCALE, SCREENSHOT_SETS } from "../lib/config.js";
import { findApp, findVersion, UserError, versionState } from "../lib/app.js";
import { EDITABLE_VERSION_STATES, planScreenshotSet } from "../lib/plan.js";
import { readAsset, uploadAsset } from "../lib/upload.js";
import { pngSize } from "../lib/png.js";
import { ensureCreativeAsset } from "../lib/asset-library.js";

const MAX_PER_SET = 10;

/** PNG files in a folder, ordered by file name (numbers compared as numbers). */
export async function listPngs(dir) {
  const names = (await readdir(dir)).filter((n) => n.toLowerCase().endsWith(".png"));
  return names.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((n) => join(dir, n));
}

/** Pure: checks a size against the allowed list in either orientation. */
export function sizeAllowed({ width, height }, allowed) {
  return allowed.some((s) => {
    const [w, h] = s.split("x").map(Number);
    return (w === width && h === height) || (w === height && h === width);
  });
}

async function exists(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function screenshots({ api, log, warn, opts }) {
  if (!opts.dir && !opts.header && !opts.search) throw new UserError("screenshots needs --dir <folder> (and optionally --header <png> --search <png>)");

  // Read and check every file before touching App Store Connect.
  const sets = [];
  if (opts.dir) {
    for (const s of SCREENSHOT_SETS) {
      const folder = join(opts.dir, s.folder);
      if (!(await exists(folder))) {
        warn(`folder not found, skipping ${s.displayType}: ${folder}`);
        continue;
      }
      const files = [];
      for (const p of await listPngs(folder)) {
        const asset = await readAsset(p);
        const size = pngSize(asset.bytes);
        if (!sizeAllowed(size, s.sizes)) {
          throw new UserError(`${p} is ${size.width}x${size.height}; ${s.displayType} accepts ${s.sizes.join(", ")}`);
        }
        files.push(asset);
      }
      if (!files.length) {
        warn(`no PNGs in ${folder}, skipping ${s.displayType}`);
        continue;
      }
      if (files.length > MAX_PER_SET) throw new UserError(`${folder} has ${files.length} PNGs; the limit is ${MAX_PER_SET}`);
      sets.push({ ...s, files });
      log(`${s.displayType}: ${files.length} file(s) from "${s.folder}"`);
    }
  }

  const app = await findApp(api);
  const version = await findVersion(api, app.id, opts.version);
  const state = versionState(version);
  if (!EDITABLE_VERSION_STATES.has(state)) throw new UserError(`Version ${opts.version} is ${state}; screenshots can't be changed now`);
  const locs = await api.getAll(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`, { "filter[locale]": LOCALE });
  const loc = locs.data.find((l) => l.attributes?.locale === LOCALE);
  if (!loc) throw new UserError(`Version ${opts.version} has no ${LOCALE} localization; run "metadata" first`);
  log(`Version ${opts.version} ${version.id} (${state}), ${LOCALE} localization ${loc.id}`);

  for (const s of sets) await syncSet({ api, log }, loc.id, s);

  if (opts.header) {
    log("Product page header");
    await ensureCreativeAsset(api, { log, warn }, { appId: app.id, localizationId: loc.id, placementType: "PRODUCT_PAGE_HEADER_ASSET", asset: await readPng(opts.header), label: "header" });
  }
  if (opts.search) {
    log("Search results artwork");
    await ensureCreativeAsset(api, { log, warn }, { appId: app.id, localizationId: loc.id, placementType: "APP_STORE_SEARCH_RESULTS_ASSET", asset: await readPng(opts.search), label: "search" });
  }
}

async function readPng(p) {
  const asset = await readAsset(p);
  const { width, height, hasAlpha } = pngSize(asset.bytes);
  if (hasAlpha) {
    throw new UserError(`${p} has an alpha channel; App Store creative assets must not. Export without transparency.`);
  }
  return Object.assign(asset, { width, height });
}

/**
 * @param {{api: import("../lib/client.js").Client, log: (l?: string) => void}} io
 * @param {string} localizationId
 * @param {{displayType: string, files: Array<Awaited<ReturnType<typeof readAsset>>>}} s
 */
async function syncSet(io, localizationId, s) {
  const { api, log } = io;
  log("");
  log(`Screenshot set ${s.displayType}`);
  const found = await api.getAll(`/v1/appStoreVersionLocalizations/${localizationId}/appScreenshotSets`, { "filter[screenshotDisplayType]": s.displayType });
  let set = found.data.find((x) => x.attributes?.screenshotDisplayType === s.displayType);
  let existing = [];
  if (!set) {
    const created = await api.post(
      "/v1/appScreenshotSets",
      { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: s.displayType }, relationships: { appStoreVersionLocalization: ref("appStoreVersionLocalizations", localizationId) } } },
      { label: s.displayType },
    );
    if (!created) {
      log(`  (dry-run) would upload ${s.files.length} screenshot(s)`);
      return;
    }
    set = created.data;
  } else {
    existing = (await api.getAll(`/v1/appScreenshotSets/${set.id}/appScreenshots`)).data;
  }

  const plan = planScreenshotSet(s.files, existing);
  if (plan.action === "keep") {
    log(`  ${existing.length} screenshot(s) already match, nothing to change`);
    return;
  }
  let order;
  if (plan.action === "reorder") {
    order = plan.order;
    log("  same files, new order");
  } else {
    const uploads = plan.slots.filter((slot) => "file" in slot).length;
    log(`  uploading ${uploads}, keeping ${plan.slots.length - uploads}, removing ${plan.remove.length} of ${existing.length} existing`);
    // Upload first, so a failed upload leaves the old screenshots in place.
    // A set holds at most MAX_PER_SET, so only when the new ones would not fit
    // are just enough old ones removed up front.
    const early = plan.remove.slice(0, Math.max(0, existing.length + uploads - MAX_PER_SET));
    for (const id of early) await api.del(`/v1/appScreenshots/${id}`, { label: "old screenshot (making room)" });
    order = [];
    for (const slot of plan.slots) {
      if ("id" in slot) {
        order.push(slot.id);
        continue;
      }
      const id = await uploadAsset(api, { type: "appScreenshots", createPath: "/v1/appScreenshots", relationship: ["appScreenshotSet", "appScreenshotSets", set.id], asset: slot.file, log });
      if (id) order.push(id);
    }
    for (const id of plan.remove.slice(early.length)) await api.del(`/v1/appScreenshots/${id}`, { label: "old screenshot" });
  }
  if (!api.dryRun && order.length) {
    await api.patch(`/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`, { data: order.map((id) => ({ type: "appScreenshots", id })) }, { label: "order by file name" });
  }
}
