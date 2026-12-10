// First runs: nothing exists yet, so every create path and upload flow runs.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ctx, fakeAsc, list, one } from "./helpers.js";
import { iap } from "../commands/iap.js";
import { screenshots } from "../commands/screenshots.js";
import { check } from "../commands/check.js";
import { status } from "../commands/status.js";
import { md5Hex } from "../lib/upload.js";

const APP = { type: "apps", id: "100", attributes: { name: "Trainy", bundleId: "in.co.trainy.app", primaryLocale: "en-US" } };
const TERRITORIES = ["GBR", "IND", "USA"];

/** A PNG header that our size reader accepts (IHDR only; enough for the fake API). */
function fakePng(width, height, colorType = 2, salt = "") {
  const b = Buffer.alloc(33 + salt.length);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = colorType;
  b.write(salt, 33, "ascii");
  return b;
}

let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "trainy-asc-"));
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Upload reservations: two parts on a fake upload host. */
function reservation(type, id, size) {
  const half = Math.floor(size / 2);
  return one({
    type,
    id,
    attributes: {
      uploadOperations: [
        { method: "PUT", url: `https://upload.example/${id}/1?X-Amz-Signature=secret`, offset: 0, length: half, requestHeaders: [{ name: "Content-Type", value: "image/png" }] },
        { method: "PUT", url: `https://upload.example/${id}/2?X-Amz-Signature=secret`, offset: half, length: size - half, requestHeaders: [] },
      ],
    },
  });
}

test("iap from scratch: creates products, prices, availability, versions, localizations and review screenshots", async () => {
  const shotPath = join(dir, "review.png");
  await writeFile(shotPath, fakePng(1206, 2622));
  const created = new Map();
  let n = 0;
  const f = fakeAsc({
    "GET /v1/apps": () => list([APP]),
    "GET /v1/territories": () => list(TERRITORIES.map((id) => ({ type: "territories", id }))),
    "GET /v1/apps/100/inAppPurchasesV2": () => list([]),
    "POST /v2/inAppPurchases": ({ body }) => one({ type: "inAppPurchases", id: body.data.attributes.productId.split(".").pop(), attributes: { ...body.data.attributes, state: "MISSING_METADATA" } }),
    "GET /v2/inAppPurchases/journey/pricePoints": () => list([{ id: "J49", attributes: { customerPrice: "49.0" } }]),
    "GET /v2/inAppPurchases/lifetime/pricePoints": () => list([{ id: "L2999", attributes: { customerPrice: "2999.0" } }]),
    // No versions yet. Availability, price schedule and review screenshot aren't routed, so they 404 (none).
    "GET /v2/inAppPurchases/journey/versions": () => list([]),
    "GET /v2/inAppPurchases/lifetime/versions": () => list([]),
    "GET /v1/apps/100/subscriptionGroups": () => list([]),
    "POST /v1/subscriptionGroups": () => one({ type: "subscriptionGroups", id: "G" }),
    "GET /v1/subscriptionGroups/G/versions": () => list([]),
    "GET /v1/subscriptionGroups/G/subscriptions": () => list([]),
    "POST /v1/subscriptions": ({ body }) => one({ type: "subscriptions", id: "S", attributes: { ...body.data.attributes, state: "MISSING_METADATA" } }),
    "GET /v1/subscriptions/S/pricePoints": () => list([{ id: "S999", attributes: { customerPrice: "999.0" } }]),
    "GET /v1/subscriptionPricePoints/S999/equalizations": () => list([{ id: "SUSA", relationships: { territory: { data: { type: "territories", id: "USA" } } } }, { id: "SGBR", relationships: { territory: { data: { type: "territories", id: "GBR" } } } }]),
    "GET /v1/subscriptions/S/prices": () => list([]),
    "GET /v1/subscriptions/S/versions": () => list([]),
    "GET /v1/inAppPurchaseVersions/*": () => list([]),
    "GET /v1/subscriptionGroupVersions/*": () => list([]),
    "GET /v1/subscriptionVersions/*": () => list([]),
    "POST /v1/inAppPurchaseAppStoreReviewScreenshots": ({ body }) => reservation("inAppPurchaseAppStoreReviewScreenshots", `R${++n}`, body.data.attributes.fileSize),
    "POST /v1/subscriptionAppStoreReviewScreenshots": ({ body }) => reservation("subscriptionAppStoreReviewScreenshots", `R${++n}`, body.data.attributes.fileSize),
    "PUT /R*": () => null,
    "PATCH /v1/*": ({ body }) => one(body.data),
    "GET /v1/inAppPurchaseAppStoreReviewScreenshots/*": () => one({ id: "x", attributes: { assetDeliveryState: { state: "COMPLETE" } } }),
    "GET /v1/subscriptionAppStoreReviewScreenshots/*": () => one({ id: "x", attributes: { assetDeliveryState: { state: "COMPLETE" } } }),
    "POST /v1/*": ({ body }) => {
      const id = `${body.data.type}-${++n}`;
      created.set(id, body);
      return one({ ...body.data, id });
    },
    "POST /v2/*": ({ body }) => one({ ...body.data, id: `${body.data.type}-${++n}` }),
  });
  const c = ctx(f.api, { opts: { "review-shot": shotPath } });
  await iap(c);
  const w = f.writes();
  const summary = w.map((r) => `${r.method} ${r.path.replace(/\/R\d+(\/\d)?$/, "/R")}`);

  // Each one-time purchase: create, availability, price, version, localization, screenshot (reserve, 2 PUTs, commit).
  const perIap = [
    "POST /v2/inAppPurchases",
    "POST /v1/inAppPurchaseAvailabilities",
    "POST /v1/inAppPurchasePriceSchedules",
    "POST /v1/inAppPurchaseVersions",
    "POST /v2/inAppPurchaseLocalizations",
    "POST /v1/inAppPurchaseAppStoreReviewScreenshots",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/inAppPurchaseAppStoreReviewScreenshots/R",
  ];
  assert.deepEqual(summary, [
    ...perIap,
    ...perIap,
    "POST /v1/subscriptionGroups",
    "POST /v1/subscriptionGroupVersions",
    "POST /v2/subscriptionGroupLocalizations",
    "POST /v1/subscriptions",
    "POST /v1/subscriptionAvailabilities",
    "POST /v1/subscriptionPrices",
    "POST /v1/subscriptionPrices",
    "POST /v1/subscriptionPrices",
    "POST /v1/subscriptionVersions",
    "POST /v2/subscriptionLocalizations",
    "POST /v1/subscriptionAppStoreReviewScreenshots",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/subscriptionAppStoreReviewScreenshots/R",
  ]);

  const consumable = w[0].body.data.attributes;
  assert.deepEqual(consumable, { name: "Journey Pass", reviewNote: consumable.reviewNote, productId: "in.co.trainy.app.pro.journey", inAppPurchaseType: "CONSUMABLE" });
  assert.match(consumable.reviewNote, /^Trainy Pro unlocks platform alerts/);
  assert.equal(w[9].body.data.attributes.familySharable, false);
  assert.deepEqual(w[1].body.data.relationships.availableTerritories.data.map((t) => t.id), TERRITORIES);
  assert.equal(w[1].body.data.attributes.availableInNewTerritories, true);
  assert.deepEqual(w[2].body.included[0].relationships.inAppPurchasePricePoint.data, { type: "inAppPurchasePricePoints", id: "J49" });
  assert.deepEqual(w[4].body.data.attributes, { locale: "en-US", name: "Journey Pass", description: "Trainy Pro for one train, from booking to arrival." });
  assert.equal(w[4].body.data.relationships.version.data.type, "inAppPurchaseVersions");
  // The commit carries the MD5 of the file.
  const shotMd5 = md5Hex(fakePng(1206, 2622));
  assert.deepEqual(w[8].body.data.attributes, { uploaded: true, sourceFileChecksum: shotMd5 });
  // Upload parts go without the API token, and the signed URLs never reach the log.
  const puts = f.requests.filter((r) => r.method === "PUT");
  assert.ok(puts.every((r) => !r.headers?.Authorization));
  assert.ok(c.lines.concat(f.lines).every((l) => !l.includes("secret")));
  // Subscription
  const sub = w.find((r) => r.path === "/v1/subscriptions").body.data.attributes;
  assert.deepEqual(sub, { name: "Season Ticket", subscriptionPeriod: "ONE_YEAR", groupLevel: 1, familySharable: false, reviewNote: sub.reviewNote, productId: "in.co.trainy.app.pro.season" });
  const prices = w.filter((r) => r.path === "/v1/subscriptionPrices").map((r) => `${r.body.data.relationships.territory.data.id}=${r.body.data.relationships.subscriptionPricePoint.data.id}`);
  assert.deepEqual(prices, ["IND=S999", "USA=SUSA", "GBR=SGBR"]);
  const groupLoc = w.find((r) => r.path === "/v2/subscriptionGroupLocalizations").body.data;
  assert.deepEqual(groupLoc.attributes, { locale: "en-US", name: "Trainy Pro" });
});

test("screenshots: replaces a set in file-name order and places the header artwork", async () => {
  const export_ = join(dir, "export");
  const phone = join(export_, "2 iPhone 6.3 inch REQUIRED (1206x2622)");
  await mkdir(phone, { recursive: true });
  // 10 sorts after 2 numerically.
  await writeFile(join(phone, "10 friends.png"), fakePng(1206, 2622, 2, "b"));
  await writeFile(join(phone, "2 map.png"), fakePng(1206, 2622, 2, "a"));
  const header = join(dir, "header.png");
  await writeFile(header, fakePng(3840, 1646));

  let n = 0;
  const f = fakeAsc({
    "GET /v1/apps": () => list([APP]),
    "GET /v1/apps/100/appStoreVersions": () => list([{ type: "appStoreVersions", id: "V1", attributes: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/appStoreVersions/V1/appStoreVersionLocalizations": () => list([{ type: "appStoreVersionLocalizations", id: "VL", attributes: { locale: "en-US" } }]),
    "GET /v1/appStoreVersionLocalizations/VL/appScreenshotSets": () => list([{ type: "appScreenshotSets", id: "SET", attributes: { screenshotDisplayType: "APP_IPHONE_61" } }]),
    "GET /v1/appScreenshotSets/SET/appScreenshots": () => list([{ type: "appScreenshots", id: "OLD", attributes: { sourceFileChecksum: "zzz", assetDeliveryState: { state: "COMPLETE" } } }]),
    "DELETE /v1/appScreenshots/OLD": () => null,
    "POST /v1/appScreenshots": ({ body }) => reservation("appScreenshots", `R${++n}`, body.data.attributes.fileSize),
    "PUT /R*": () => null,
    "PATCH /v1/appScreenshots/*": ({ body }) => one(body.data),
    "GET /v1/appScreenshots/*": () => one({ id: "x", attributes: { assetDeliveryState: { state: "COMPLETE" } } }),
    "PATCH /v1/appScreenshotSets/SET/relationships/appScreenshots": () => null,
    // Asset library
    "GET /v1/apps/100/assetLibrary": () => one({ type: "appAssetLibraries", id: "100" }),
    "GET /v1/appAssetLibraries/100/images": () => list([]),
    "POST /v1/appAssetLibraryImages": ({ body }) => reservation("appAssetLibraryImages", `R${++n}`, body.data.attributes.fileSize),
    "PATCH /v1/appAssetLibraryImages/*": ({ body }) => one(body.data),
    "GET /v1/appAssetLibraryImages/*": ({ url }) => one({ type: "appAssetLibraryImages", id: url.pathname.split("/").pop(), attributes: { state: "PREPARE_FOR_SUBMISSION", specId: "HEADER_SPEC" } }),
    "GET /v1/appAssetLibraryRefData": ({ url }) => {
      assert.equal(url.searchParams.has("limit"), false, "ref data takes no limit");
      return list([
        {
          type: "appAssetLibraryRefData",
          id: "1",
          attributes: {
            placementProfileGroups: [{ placementProfileGroupId: "IPHONE_G", platform: "IPHONE_APP_STORE" }, { placementProfileGroupId: "IPAD_G", platform: "IPAD_APP_STORE" }],
            placementTypes: [{ placementTypeId: "PRODUCT_PAGE_HEADER_ASSET", specMappings: [{ placementGroupId: "IPHONE_G", specs: ["HEADER_SPEC"] }, { placementGroupId: "IPAD_G", specs: ["HEADER_SPEC"] }] }],
          },
        },
      ]);
    },
    "GET /v1/appStoreVersionLocalizations/VL/placements": () =>
      list([{ type: "appAssetLibraryPlacements", id: "PL-OLD", attributes: { placementType: "PRODUCT_PAGE_HEADER_ASSET", placementGroup: "IPHONE_G" }, relationships: { image: { data: { type: "appAssetLibraryImages", id: "OLDIMG" } } } }]),
    "DELETE /v1/appAssetLibraryPlacements/PL-OLD": () => null,
    "POST /v1/appAssetLibraryPlacements": ({ body }) => one({ ...body.data, id: `PL${++n}` }),
  });
  const c = ctx(f.api, { opts: { dir: export_, header } });
  await screenshots(c);
  const w = f.writes();
  const summary = w.map((r) => `${r.method} ${r.path.replace(/\/R\d+(\/\d)?$/, "/R")}`);
  assert.deepEqual(summary, [
    "POST /v1/appScreenshots",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/appScreenshots/R",
    "POST /v1/appScreenshots",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/appScreenshots/R",
    "DELETE /v1/appScreenshots/OLD",
    "PATCH /v1/appScreenshotSets/SET/relationships/appScreenshots",
    "POST /v1/appAssetLibraryImages",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/appAssetLibraryImages/R",
    "POST /v1/appAssetLibraryPlacements",
    "DELETE /v1/appAssetLibraryPlacements/PL-OLD",
    "POST /v1/appAssetLibraryPlacements",
  ]);
  assert.equal(w[0].body.data.attributes.fileName, "2 map.png");
  assert.equal(w[4].body.data.attributes.fileName, "10 friends.png");
  assert.deepEqual(w[9].body.data.map((d) => d.id), ["R1", "R2"]);
  assert.equal(w[10].body.data.attributes.category, "CREATIVE_ASSETS");
  assert.deepEqual(w[13].body.data.attributes, { uploaded: true });
  assert.deepEqual(w[14].body.data.attributes, { placementType: "PRODUCT_PAGE_HEADER_ASSET", placementGroup: "IPAD_G" });
  assert.deepEqual(w[14].body.data.relationships.appStoreVersionLocalization.data, { type: "appStoreVersionLocalizations", id: "VL" });
  assert.ok(c.warnings.some((x) => x.includes("folder not found")), "missing iPad and 6.9 folders are warnings");
});

test("screenshots: a file of the wrong size stops before any write", async () => {
  const export_ = join(dir, "bad");
  const phone = join(export_, "1 iPhone 6.9 inch (1320x2868)");
  await mkdir(phone, { recursive: true });
  await writeFile(join(phone, "1.png"), fakePng(1206, 2622));
  const f = fakeAsc({});
  await assert.rejects(screenshots(ctx(f.api, { opts: { dir: export_ } })), /APP_IPHONE_67 accepts/);
  assert.equal(f.requests.length, 0);
});

/** A one-set export folder ("2 map.png", "10 friends.png") and a fake set holding `existing`. */
async function screenshotSetCase(name, existing, { failUpload = 0 } = {}) {
  const export_ = join(dir, name);
  const phone = join(export_, "2 iPhone 6.3 inch REQUIRED (1206x2622)");
  await mkdir(phone, { recursive: true });
  await writeFile(join(phone, "2 map.png"), fakePng(1206, 2622, 2, "a"));
  await writeFile(join(phone, "10 friends.png"), fakePng(1206, 2622, 2, "b"));
  let n = 0;
  const f = fakeAsc({
    "GET /v1/apps": () => list([APP]),
    "GET /v1/apps/100/appStoreVersions": () => list([{ type: "appStoreVersions", id: "V1", attributes: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/appStoreVersions/V1/appStoreVersionLocalizations": () => list([{ type: "appStoreVersionLocalizations", id: "VL", attributes: { locale: "en-US" } }]),
    "GET /v1/appStoreVersionLocalizations/VL/appScreenshotSets": () => list([{ type: "appScreenshotSets", id: "SET", attributes: { screenshotDisplayType: "APP_IPHONE_61" } }]),
    "GET /v1/appScreenshotSets/SET/appScreenshots": () => list(existing),
    "DELETE /v1/appScreenshots/*": () => null,
    "POST /v1/appScreenshots": ({ body }) =>
      ++n === failUpload
        ? new Response(JSON.stringify({ errors: [{ status: "409", code: "STATE_ERROR", title: "x", detail: "upload refused" }] }), { status: 409 })
        : reservation("appScreenshots", `R${n}`, body.data.attributes.fileSize),
    "PUT /R*": () => null,
    "PATCH /v1/appScreenshots/*": ({ body }) => one(body.data),
    "GET /v1/appScreenshots/*": () => one({ id: "x", attributes: { assetDeliveryState: { state: "COMPLETE" } } }),
    "PATCH /v1/appScreenshotSets/SET/relationships/appScreenshots": () => null,
  });
  return { f, c: ctx(f.api, { opts: { dir: export_ } }) };
}

const shotSummary = (f) => f.writes().map((r) => `${r.method} ${r.path.replace(/\/R\d+(\/\d)?$/, "/R")}`);

test("screenshots: a failed upload leaves the old screenshots in place", async () => {
  const { f, c } = await screenshotSetCase("failed-upload", [{ type: "appScreenshots", id: "OLD", attributes: { sourceFileChecksum: "zzz", assetDeliveryState: { state: "COMPLETE" } } }], { failUpload: 2 });
  await assert.rejects(screenshots(c), /upload refused/);
  assert.ok(!f.writes().some((r) => r.method === "DELETE"), "nothing deleted");
  assert.ok(!f.writes().some((r) => r.path.endsWith("/relationships/appScreenshots")), "not reordered");
});

test("screenshots: a screenshot with the same checksum is kept, the others replaced", async () => {
  const md5 = md5Hex(fakePng(1206, 2622, 2, "a"));
  const { f, c } = await screenshotSetCase("reuse", [
    { type: "appScreenshots", id: "OLD", attributes: { sourceFileChecksum: "zzz", assetDeliveryState: { state: "COMPLETE" } } },
    { type: "appScreenshots", id: "MAP", attributes: { sourceFileChecksum: md5, assetDeliveryState: { state: "COMPLETE" } } },
  ]);
  await screenshots(c);
  assert.deepEqual(shotSummary(f), [
    "POST /v1/appScreenshots",
    "PUT /R",
    "PUT /R",
    "PATCH /v1/appScreenshots/R",
    "DELETE /v1/appScreenshots/OLD",
    "PATCH /v1/appScreenshotSets/SET/relationships/appScreenshots",
  ]);
  const w = f.writes();
  assert.equal(w[0].body.data.attributes.fileName, "10 friends.png");
  assert.deepEqual(w[5].body.data.map((d) => d.id), ["MAP", "R1"]);
});

test("screenshots: a full set has only as many old screenshots removed first as the new ones need", async () => {
  const old = Array.from({ length: 10 }, (_, i) => ({ type: "appScreenshots", id: `OLD${i}`, attributes: { sourceFileChecksum: `x${i}`, assetDeliveryState: { state: "COMPLETE" } } }));
  const { f, c } = await screenshotSetCase("full", old);
  await screenshots(c);
  const summary = shotSummary(f);
  assert.deepEqual(summary.slice(0, 3), ["DELETE /v1/appScreenshots/OLD0", "DELETE /v1/appScreenshots/OLD1", "POST /v1/appScreenshots"]);
  assert.equal(summary.filter((s) => s.startsWith("DELETE")).length, 10);
  assert.equal(summary.at(-1), "PATCH /v1/appScreenshotSets/SET/relationships/appScreenshots");
});

test("check and status only read", async () => {
  const f = fakeAsc({
    "GET /v1/apps": () => list([APP]),
    "GET /v1/apps/100/appStoreVersions": () => list([{ type: "appStoreVersions", id: "V1", attributes: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION" } }]),
    "GET /v1/apps/100/inAppPurchasesV2": () =>
      new Response(JSON.stringify({ errors: [{ status: "403", code: "FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED", title: "t", detail: "agreement missing" }] }), { status: 403 }),
    "GET /v1/apps/100/subscriptionGroups": () => list([]),
    "GET /v1/reviewSubmissions": () => list([]),
    "GET /v1/apps/100/appPricePoints": () => list([]),
    "GET /v1/builds": () => ({ data: [{ id: "B", attributes: { version: "3", processingState: "PROCESSING", uploadedDate: "2026-12-10" }, relationships: { preReleaseVersion: { data: { id: "P" } } } }], included: [{ type: "preReleaseVersions", id: "P", attributes: { version: "1.0" } }] }),
    "GET /v1/appStoreVersions/V1/build": () => ({ data: null }),
  });
  const c1 = ctx(f.api);
  await check(c1);
  assert.ok(c1.lines.some((l) => l.includes("FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED")));
  assert.ok(c1.lines.some((l) => l.includes("Business")));
  const c2 = ctx(f.api);
  await assert.rejects(status(c2)); // purchases read hits the same 403
  assert.ok(c2.lines.some((l) => l.includes("1.0 (3)  PROCESSING")));
  assert.deepEqual(f.writes(), []);
});
