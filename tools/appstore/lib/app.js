// Lookups shared by several commands.

import { BUNDLE_ID, PLATFORM } from "./config.js";
import { pickVersion } from "./plan.js";

export class UserError extends Error {}

/** The Trainy app record. The API cannot create app records, so it must exist. */
export async function findApp(api) {
  // GET /v1/apps?filter[bundleId]=... matches more than exact ids, so check client side.
  const { data } = await api.getAll("/v1/apps", { "filter[bundleId]": BUNDLE_ID });
  const app = data.find((a) => a.attributes?.bundleId === BUNDLE_ID);
  if (!app) {
    throw new UserError(
      `No app with bundle ID ${BUNDLE_ID} in App Store Connect. Create it first: run "bundle-ids", then in ` +
        "App Store Connect choose Apps > + > New App (the API cannot create app records).",
    );
  }
  return app;
}

/** All App Store versions for iOS, newest first as Apple returns them. */
export async function listVersions(api, appId) {
  const { data } = await api.getAll(`/v1/apps/${appId}/appStoreVersions`, { "filter[platform]": PLATFORM, limit: 50 });
  return data;
}

/** The version to work on (`versionString`, default 1.0). */
export async function findVersion(api, appId, versionString, { required = true } = {}) {
  const v = pickVersion(await listVersions(api, appId), versionString);
  if (!v && required) {
    throw new UserError(`No iOS App Store version ${versionString}. Run "metadata" first, which creates it.`);
  }
  return v;
}

/** All territory ids (about 175). */
export async function allTerritories(api) {
  const { data } = await api.getAll("/v1/territories");
  return data.map((t) => t.id).sort();
}

export const today = () => new Date().toISOString().slice(0, 10);

export function versionState(v) {
  return v?.attributes?.appVersionState ?? v?.attributes?.appStoreState ?? "UNKNOWN";
}
