// Asset uploads: reserve, PUT the parts, commit with an MD5 checksum, then wait.
// https://developer.apple.com/documentation/appstoreconnectapi/uploading-assets-to-app-store-connect
//
// Upload URLs are pre-signed, so they are secrets of a kind: never log them.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { ref } from "./client.js";

export function md5Hex(buf) {
  return createHash("md5").update(buf).digest("hex");
}

/** Reads a file and returns what an upload reservation needs. */
export async function readAsset(filePath) {
  const bytes = await readFile(filePath);
  return { filePath, fileName: basename(filePath), fileSize: bytes.length, bytes, md5: md5Hex(bytes) };
}

/**
 * Splits the file into the parts Apple asked for. Pure; checks that the parts
 * cover the file exactly once.
 * @param {Array<{method: string, url: string, offset: number, length: number, requestHeaders?: Array<{name: string, value: string}>}>} ops
 * @param {number} fileSize
 */
export function planUploadParts(ops, fileSize) {
  if (!Array.isArray(ops) || ops.length === 0) throw new Error("The reservation returned no upload operations");
  const sorted = [...ops].sort((a, b) => a.offset - b.offset);
  let expected = 0;
  for (const op of sorted) {
    if (op.offset !== expected) throw new Error(`Upload operations leave a gap or overlap at byte ${expected}`);
    expected += op.length;
  }
  if (expected !== fileSize) throw new Error(`Upload operations cover ${expected} bytes, file has ${fileSize}`);
  return sorted.map((op) => ({
    method: op.method || "PUT",
    url: op.url,
    start: op.offset,
    end: op.offset + op.length,
    headers: Object.fromEntries((op.requestHeaders ?? []).map((h) => [h.name, h.value])),
  }));
}

/** PUTs every part. No Authorization header: the URLs carry their own signature. */
export async function sendUploadParts(ops, bytes, fetchImpl = fetch) {
  const parts = planUploadParts(ops, bytes.length);
  for (const [i, p] of parts.entries()) {
    const res = await fetchImpl(p.url, { method: p.method, headers: p.headers, body: bytes.subarray(p.start, p.end) });
    if (!res.ok) throw new Error(`Uploading part ${i + 1} of ${parts.length} failed with HTTP ${res.status}`);
  }
  return parts.length;
}

/**
 * Generic reserve, upload, commit for screenshot-like resources (appScreenshots,
 * inAppPurchaseAppStoreReviewScreenshots, subscriptionAppStoreReviewScreenshots).
 *
 * @param {import("./client.js").Client} api
 * @param {{
 *   type: string,                     // e.g. "appScreenshots"
 *   createPath: string,               // e.g. "/v1/appScreenshots"
 *   relationship: [string, string, string], // [name, type, id]
 *   asset: {fileName: string, fileSize: number, bytes: Buffer, md5: string},
 *   checksumOnCommit?: boolean,
 *   log: (l: string) => void,
 *   fetchImpl?: typeof fetch,
 *   waitForComplete?: boolean,
 * }} o
 * @returns {Promise<string|null>} the new resource id (null in dry-run)
 */
export async function uploadAsset(api, { type, createPath, relationship, asset, checksumOnCommit = true, log, fetchImpl = api.rawFetch ?? fetch, waitForComplete = true }) {
  const [relName, relType, relIdValue] = relationship;
  const reserved = await api.post(
    createPath,
    {
      data: {
        type,
        attributes: { fileName: asset.fileName, fileSize: asset.fileSize },
        relationships: { [relName]: ref(relType, relIdValue) },
      },
    },
    { label: `${type} ${asset.fileName} (${asset.fileSize} bytes)` },
  );
  if (!reserved) return null; // dry-run
  const id = reserved.data.id;
  const n = await sendUploadParts(reserved.data.attributes.uploadOperations, asset.bytes, fetchImpl);
  log(`    uploaded ${n} part(s) for ${type} ${id}`);
  const attributes = checksumOnCommit ? { uploaded: true, sourceFileChecksum: asset.md5 } : { uploaded: true };
  await api.patch(`${createPath}/${id}`, { data: { type, id, attributes } }, { label: "commit" });
  if (waitForComplete) await waitForAssetDelivery(api, `${createPath}/${id}`, { log });
  return id;
}

/**
 * Polls a screenshot-like resource until assetDeliveryState.state is COMPLETE.
 * Throws with Apple's errors if it FAILED.
 */
export async function waitForAssetDelivery(api, path, { log, timeoutMs = 5 * 60_000, intervalMs = 3000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await api.get(path);
    const st = res?.data?.attributes?.assetDeliveryState;
    const state = st?.state ?? "UNKNOWN";
    if (state === "COMPLETE") return res.data;
    if (state === "FAILED") {
      const errs = (st?.errors ?? []).map((e) => `${e.code}: ${e.description ?? ""}`).join("; ");
      throw new Error(`${path} processing FAILED${errs ? `: ${errs}` : ""}`);
    }
    if (Date.now() > deadline) throw new Error(`${path} still ${state} after ${Math.round(timeoutMs / 1000)}s`);
    log?.(`    ${path.split("/").slice(-2).join(" ")} is ${state}, waiting`);
    await sleep(intervalMs);
  }
}
