// Product page header and search results artwork (iOS 27+), through the App
// Asset Library added in App Store Connect API 4.5.x. Spec 4.6.1:
//   GET  /v1/apps/{id}/assetLibrary
//   GET  /v1/appAssetLibraries/{id}/images?filter[referenceName]=...
//   POST /v1/appAssetLibraryImages  {category: CREATIVE_ASSETS, fileName, fileSize, referenceName}
//        -> uploadOperations; PUT parts; PATCH {uploaded: true} (no checksum attribute here)
//   GET  /v1/appAssetLibraryImages/{id}  until state leaves AWAITING_UPLOAD / UPLOAD_COMPLETE
//   GET  /v1/appAssetLibraryRefData?filter[placementTypes]=...  (placement groups and specs; no paging)
//   GET  /v1/appStoreVersionLocalizations/{id}/placements?filter[placementType]=...
//   POST /v1/appAssetLibraryPlacements {placementType, placementGroup} + image + appStoreVersionLocalization
//   DELETE /v1/appAssetLibraryPlacements/{id}
// https://developer.apple.com/documentation/appstoreconnectapi/app-asset-library
//
// Placement types: PRODUCT_PAGE_HEADER_ASSET and APP_STORE_SEARCH_RESULTS_ASSET.
// Placement group ids come from the reference data, not from a fixed enum, so
// we read them and place the image in every iPhone/iPad group whose spec list
// includes the processed image's specId.

import { ref, relId } from "./client.js";
import { sendUploadParts } from "./upload.js";

const PROCESSING = new Set(["AWAITING_UPLOAD", "UPLOAD_COMPLETE"]);
const IOS_PLATFORMS = new Set(["IPHONE_APP_STORE", "IPAD_APP_STORE", "ANY"]);

/**
 * Pure: which placement groups accept an image with this spec.
 * @param {any[]} refData  data array from GET /v1/appAssetLibraryRefData
 * @param {string} placementType
 * @param {string|null} specId
 */
export function placementGroupsFor(refData, placementType, specId) {
  const groups = new Map();
  const platformOf = new Map();
  for (const d of refData) {
    for (const g of d.attributes?.placementProfileGroups ?? []) platformOf.set(g.placementProfileGroupId, g.platform);
  }
  for (const d of refData) {
    for (const pt of d.attributes?.placementTypes ?? []) {
      if (pt.placementTypeId !== placementType) continue;
      for (const m of pt.specMappings ?? []) {
        const platform = platformOf.get(m.placementGroupId);
        if (platform && !IOS_PLATFORMS.has(platform)) continue;
        if (specId && !(m.specs ?? []).includes(specId)) continue;
        groups.set(m.placementGroupId, platform ?? "UNKNOWN");
      }
    }
  }
  return [...groups.keys()].sort();
}

/** Uploads (or reuses) a creative asset image, keyed by its MD5 in referenceName. */
async function ensureImage(api, log, libraryId, asset, label) {
  const referenceName = `trainy-${label}-${asset.md5}`;
  const found = await api.getAll(`/v1/appAssetLibraries/${libraryId}/images`, { "filter[referenceName]": referenceName });
  let image = found.data.find((i) => i.attributes?.referenceName === referenceName && !["FAILED", "AWAITING_UPLOAD", "ARCHIVED", "REJECTED"].includes(i.attributes?.state));
  if (image) {
    log(`  ${label} image already uploaded: ${image.id} (${image.attributes.state})`);
  } else {
    const reserved = await api.post(
      "/v1/appAssetLibraryImages",
      {
        data: {
          type: "appAssetLibraryImages",
          attributes: { category: "CREATIVE_ASSETS", fileName: asset.fileName, fileSize: asset.fileSize, referenceName },
          relationships: { assetLibrary: ref("appAssetLibraries", libraryId) },
        },
      },
      { label: `${label} ${asset.fileName}` },
    );
    if (!reserved) return null;
    const id = reserved.data.id;
    await sendUploadParts(reserved.data.attributes.uploadOperations, asset.bytes, api.rawFetch);
    await api.patch(`/v1/appAssetLibraryImages/${id}`, { data: { type: "appAssetLibraryImages", id, attributes: { uploaded: true } } }, { label: "commit" });
    image = reserved.data;
  }
  // Wait for processing; it assigns the specId we need for placement groups.
  const deadline = Date.now() + 5 * 60_000;
  for (;;) {
    const res = await api.get(`/v1/appAssetLibraryImages/${image.id}`);
    const st = res.data.attributes?.state;
    if (st === "FAILED") {
      const why = (res.data.attributes?.stateDetails ?? []).map((d) => JSON.stringify(d)).join("; ");
      throw new Error(`${label} image ${image.id} FAILED processing ${why}`);
    }
    if (!PROCESSING.has(st)) return res.data;
    if (Date.now() > deadline) throw new Error(`${label} image ${image.id} still ${st} after 5 minutes; run again later`);
    log(`    ${label} image is ${st}, waiting`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/**
 * Places `asset` as `placementType` on a version localization, replacing other
 * images in the same groups.
 */
export async function ensureCreativeAsset(api, { log, warn }, { appId, localizationId, placementType, asset, label }) {
  const lib = await api.getOrNull(`/v1/apps/${appId}/assetLibrary`);
  if (!lib) throw new Error("This app has no asset library (GET /v1/apps/{id}/assetLibrary returned nothing)");
  const image = await ensureImage(api, log, lib.data.id, asset, label);
  if (!image) {
    log(`  (dry-run) would then place it as ${placementType}`);
    return;
  }
  const specId = image.attributes?.specId ?? null;
  // This endpoint declares no limit parameter, so call it without paging.
  const refData = await api.get("/v1/appAssetLibraryRefData", { "filter[placementTypes]": placementType });
  const groups = placementGroupsFor(refData?.data ?? [], placementType, specId);
  if (!groups.length) {
    throw new Error(`No iPhone/iPad placement group accepts this ${label} image (spec ${specId ?? "unknown"}). Check its size: header 3840x1646, search results 3:2 (for example 3840x2560).`);
  }
  log(`  ${label}: spec ${specId ?? "?"}, groups ${groups.join(", ")}`);

  const existing = await api.getAll(`/v1/appStoreVersionLocalizations/${localizationId}/placements`, { "filter[placementType]": placementType, include: "image" });
  for (const group of groups) {
    const inGroup = existing.data.filter((p) => p.attributes?.placementGroup === group);
    if (inGroup.some((p) => relId(p, "image") === image.id)) {
      log(`  ${placementType} ${group}: already this image`);
      continue;
    }
    for (const old of inGroup) await api.del(`/v1/appAssetLibraryPlacements/${old.id}`, { label: `old ${placementType} ${group}` });
    await api.post(
      "/v1/appAssetLibraryPlacements",
      {
        data: {
          type: "appAssetLibraryPlacements",
          attributes: { placementType, placementGroup: group },
          relationships: {
            image: ref("appAssetLibraryImages", image.id),
            appStoreVersionLocalization: ref("appStoreVersionLocalizations", localizationId),
          },
        },
      },
      { label: `${placementType} ${group}` },
    );
  }
  if (existing.data.some((p) => !groups.includes(p.attributes?.placementGroup))) {
    warn(`${placementType} has placements in other groups (for example visionOS); left as they are`);
  }
}
