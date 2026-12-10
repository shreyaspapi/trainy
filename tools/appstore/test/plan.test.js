import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  AGE_RATING_NONE,
  availabilityComplete,
  currentPricesByTerritory,
  diffAttributes,
  findPricePoint,
  missingCapabilities,
  nearestPricePoints,
  pickBuild,
  pickEditableAppInfo,
  pickVersion,
  planAppAvailability,
  planProductVersion,
  planScreenshotSet,
  planTerritoryPrices,
} from "../lib/plan.js";
import { IN_APP_PURCHASES, LISTING_PATH, SUBSCRIPTION, validateTexts } from "../lib/config.js";
import { placementGroupsFor } from "../lib/asset-library.js";
import { planUploadParts, sendUploadParts, md5Hex } from "../lib/upload.js";
import { pngSize } from "../lib/png.js";
import { sizeAllowed } from "../commands/screenshots.js";

test("diffAttributes returns only what differs, CRLF equal to LF, null equal to empty", () => {
  assert.deepEqual(diffAttributes({ a: "x\r\ny", b: null, c: 1 }, { a: "x\ny", b: "", c: 2 }), { c: 2 });
  assert.deepEqual(diffAttributes({ releaseType: "AFTER_APPROVAL" }, { releaseType: "MANUAL", skip: undefined }), { releaseType: "MANUAL" });
  assert.deepEqual(diffAttributes({ familySharable: false }, { familySharable: false }), {});
  assert.deepEqual(diffAttributes(undefined, { x: false }), { x: false });
});

test("findPricePoint matches 49 to '49.0' and gives near misses", () => {
  const pts = [{ id: "a", attributes: { customerPrice: "39.0" } }, { id: "b", attributes: { customerPrice: "49.0" } }, { id: "c", attributes: { customerPrice: "2999.0" } }];
  assert.equal(findPricePoint(pts, 49).id, "b");
  assert.equal(findPricePoint(pts, 2999).id, "c");
  assert.equal(findPricePoint(pts, 50), null);
  assert.deepEqual(nearestPricePoints(pts, 45, 2), ["49.0", "39.0"]);
  assert.equal(findPricePoint([{ id: "f", attributes: { customerPrice: "0.0" } }], 0).id, "f");
});

test("planTerritoryPrices: create missing, keep same, report different", () => {
  const wanted = new Map([["IND", "p1"], ["USA", "p2"], ["GBR", "p3"]]);
  const existing = new Map([["IND", "p1"], ["USA", "pX"]]);
  assert.deepEqual(planTerritoryPrices(wanted, existing), {
    create: [{ territory: "GBR", pointId: "p3" }],
    conflicts: [{ territory: "USA", have: "pX", want: "p2" }],
    unchanged: 1,
  });
});

test("currentPricesByTerritory ignores future and MONTHLY prices and keeps the latest current one", () => {
  const p = (t, point, startDate, planType) => ({
    attributes: { startDate, planType },
    relationships: { territory: { data: { id: t } }, subscriptionPricePoint: { data: { id: point } } },
  });
  const m = currentPricesByTerritory(
    [p("IND", "old", null), p("IND", "new", "2026-01-01"), p("IND", "future", "2027-06-01"), p("USA", "monthly", null, "MONTHLY"), p("GBR", "g", null, "UPFRONT")],
    "2026-12-10",
  );
  assert.deepEqual(Object.fromEntries(m), { IND: "new", GBR: "g" });
});

test("missingCapabilities compares by type", () => {
  const existing = [{ attributes: { capabilityType: "PUSH_NOTIFICATIONS" } }, { attributes: { capabilityType: "IN_APP_PURCHASE" } }];
  const want = [{ type: "APPLE_ID_AUTH" }, { type: "PUSH_NOTIFICATIONS" }, { type: "APP_GROUPS" }, { type: "IN_APP_PURCHASE", optional: true }];
  assert.deepEqual(missingCapabilities(existing, want).map((c) => c.type), ["APPLE_ID_AUTH", "APP_GROUPS"]);
});

test("planScreenshotSet: keep, reorder, replace", () => {
  const shot = (id, sum, state = "COMPLETE") => ({ id, attributes: { sourceFileChecksum: sum, assetDeliveryState: { state } } });
  const files = [{ fileName: "1.png", md5: "a" }, { fileName: "2.png", md5: "b" }];
  assert.deepEqual(planScreenshotSet(files, [shot("x", "a"), shot("y", "b")]), { action: "keep" });
  assert.deepEqual(planScreenshotSet(files, [shot("y", "b"), shot("x", "a")]), { action: "reorder", order: ["x", "y"] });
  assert.equal(planScreenshotSet(files, [shot("x", "a"), shot("y", "c")]).action, "replace");
  assert.equal(planScreenshotSet(files, [shot("x", "a"), shot("y", "b", "UPLOAD_COMPLETE")]).action, "replace");
  assert.deepEqual(planScreenshotSet(files, []), { action: "replace", slots: [{ file: files[0] }, { file: files[1] }], remove: [] });
});

test("planScreenshotSet: replace reuses processed screenshots with the same checksum", () => {
  const shot = (id, sum, state = "COMPLETE") => ({ id, attributes: { sourceFileChecksum: sum, assetDeliveryState: { state } } });
  const files = [{ fileName: "1.png", md5: "a" }, { fileName: "2.png", md5: "b" }, { fileName: "3.png", md5: "a" }];
  // "a" exists once (reused once), "b" exists but is not processed (uploaded again).
  assert.deepEqual(planScreenshotSet(files, [shot("y", "b", "FAILED"), shot("x", "a"), shot("z", "c")]), {
    action: "replace",
    slots: [{ id: "x" }, { file: files[1] }, { file: files[2] }],
    remove: ["y", "z"],
  });
});

test("planProductVersion picks the latest version and its mode", () => {
  const v = (id, version, state) => ({ id, attributes: { version, state } });
  assert.deepEqual(planProductVersion([]), { mode: "create" });
  assert.equal(planProductVersion([v("1", 1, "APPROVED"), v("2", 2, "PREPARE_FOR_SUBMISSION")]).mode, "edit");
  assert.equal(planProductVersion([v("1", 1, "WAITING_FOR_REVIEW")]).mode, "locked");
  assert.deepEqual(planProductVersion([v("1", 1, "APPROVED")]), { mode: "live", id: "1", state: "APPROVED" });
});

test("pickVersion prefers the editable 1.0; pickEditableAppInfo skips the live info", () => {
  const versions = [
    { id: "live", attributes: { versionString: "1.0", appVersionState: "READY_FOR_DISTRIBUTION" } },
    { id: "edit", attributes: { versionString: "1.0", appVersionState: "PREPARE_FOR_SUBMISSION" } },
  ];
  assert.equal(pickVersion(versions, "1.0").id, "edit");
  assert.equal(pickVersion(versions, "2.0"), null);
  assert.equal(pickEditableAppInfo([{ id: "a", attributes: { state: "READY_FOR_DISTRIBUTION" } }, { id: "b", attributes: { state: "PREPARE_FOR_SUBMISSION" } }]).id, "b");
});

test("pickBuild: newest VALID, or the given number", () => {
  const b = (id, version, processingState, uploadedDate, expired = false) => ({ id, attributes: { version, processingState, uploadedDate, expired } });
  const builds = [b("1", "5", "VALID", "2026-12-01T00:00:00Z"), b("2", "6", "PROCESSING", "2026-12-02T00:00:00Z"), b("3", "4", "VALID", "2026-11-01T00:00:00Z"), b("4", "7", "VALID", "2026-12-03T00:00:00Z", true)];
  assert.equal(pickBuild(builds).id, "1");
  assert.equal(pickBuild(builds, "6").id, "2");
  assert.equal(pickBuild(builds, "7"), null);
});

test("planAppAvailability and availabilityComplete", () => {
  assert.deepEqual(planAppAvailability(["IND", "USA"], null), { action: "create", territories: ["IND", "USA"] });
  const cur = { availableInNewTerritories: true, territories: [{ id: "t1", territory: "IND", available: true }, { id: "t2", territory: "USA", available: false }] };
  assert.deepEqual(planAppAvailability(["IND", "USA"], cur), { action: "update", enable: ["t2"], missing: [], newTerritoriesOff: false });
  cur.territories[1].available = true;
  assert.equal(planAppAvailability(["IND", "USA"], cur).action, "keep");
  assert.equal(availabilityComplete(["IND", "USA"], true, ["USA", "IND"]), true);
  assert.equal(availabilityComplete(["IND", "USA"], false, ["USA", "IND"]), false);
  assert.equal(availabilityComplete(["IND", "USA"], true, ["IND"]), false);
});

test("age rating: every field from the 4.6.1 AgeRatingDeclarationUpdateRequest, all none", () => {
  // Attribute names copied from the spec (minus nullable free-text fields and the deprecated override).
  const spec = [
    "advertising", "alcoholTobaccoOrDrugUseOrReferences", "contests", "datingAndRelationships", "gambling", "gamblingSimulated",
    "gunsOrOtherWeapons", "healthOrWellnessTopics", "lootBox", "medicalOrTreatmentInformation", "messagingAndChat", "parentalControls",
    "profanityOrCrudeHumor", "ageAssurance", "sexualContentGraphicAndNudity", "sexualContentOrNudity", "sharedLocation", "socialMedia",
    "socialMediaAgeRestricted", "horrorOrFearThemes", "matureOrSuggestiveThemes", "unrestrictedWebAccess", "userGeneratedContent",
    "violenceCartoonOrFantasy", "violenceRealisticProlongedGraphicOrSadistic", "violenceRealistic", "ageRatingOverrideV2", "koreaAgeRatingOverride",
  ];
  assert.deepEqual(Object.keys(AGE_RATING_NONE).sort(), [...spec].sort());
  for (const v of Object.values(AGE_RATING_NONE)) assert.ok(v === false || v === "NONE");
});

test("listing.json and product texts fit Apple's limits", async () => {
  const listing = JSON.parse(await readFile(LISTING_PATH, "utf8"));
  assert.deepEqual(validateTexts(listing), []);
  assert.ok(!/—/.test(JSON.stringify(listing)), "no em dashes");
  assert.ok(listing.description.startsWith("Trainy shows where your train is right now, on a map of India."));
  assert.equal(listing.keywords, "pnr,running,railway,platform,coach,position,delay,station,board,tracker,rail,india,berth,ticket,map");
  for (const p of [...IN_APP_PURCHASES, SUBSCRIPTION]) assert.ok([...p.description].length <= 55, p.productId);
  assert.ok(validateTexts({ ...listing, promotionalText: "x".repeat(171) }).some((s) => /promotionalText/.test(s)));
});

test("planUploadParts checks coverage and maps headers", () => {
  const ops = [
    { method: "PUT", url: "u2", offset: 5, length: 5, requestHeaders: [{ name: "Content-Type", value: "image/png" }] },
    { method: "PUT", url: "u1", offset: 0, length: 5 },
  ];
  const parts = planUploadParts(ops, 10);
  assert.deepEqual(parts.map((p) => [p.url, p.start, p.end]), [["u1", 0, 5], ["u2", 5, 10]]);
  assert.deepEqual(parts[1].headers, { "Content-Type": "image/png" });
  assert.throws(() => planUploadParts(ops, 11));
  assert.throws(() => planUploadParts([{ method: "PUT", url: "u", offset: 1, length: 9 }], 10));
});

test("sendUploadParts PUTs each slice without an Authorization header", async () => {
  const seen = [];
  const bytes = Buffer.from("0123456789");
  const fetchImpl = async (url, init) => {
    seen.push({ url, body: Buffer.from(init.body).toString(), auth: init.headers?.Authorization });
    return new Response(null, { status: 200 });
  };
  await sendUploadParts([{ method: "PUT", url: "https://up/1", offset: 0, length: 4 }, { method: "PUT", url: "https://up/2", offset: 4, length: 6 }], bytes, /** @type {any} */ (fetchImpl));
  assert.deepEqual(seen.map((s) => s.body), ["0123", "456789"]);
  assert.ok(seen.every((s) => s.auth === undefined));
  assert.equal(md5Hex(bytes), "781e5e245d69b566979b86e28d23f2c7");
});

test("pngSize reads IHDR; sizeAllowed accepts either orientation", () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(2752, 16);
  png.writeUInt32BE(2064, 20);
  png[24] = 8;
  png[25] = 2;
  assert.deepEqual(pngSize(png), { width: 2752, height: 2064, hasAlpha: false });
  png[25] = 6;
  assert.equal(pngSize(png).hasAlpha, true);
  assert.throws(() => pngSize(Buffer.from("not a png at all, really not")));
  assert.equal(sizeAllowed({ width: 2752, height: 2064 }, ["2064x2752"]), true);
  assert.equal(sizeAllowed({ width: 1206, height: 2622 }, ["1206x2622"]), true);
  assert.equal(sizeAllowed({ width: 1320, height: 2868 }, ["1206x2622"]), false);
});

test("placementGroupsFor picks iPhone/iPad groups that accept the spec", () => {
  const refData = [
    {
      attributes: {
        placementProfileGroups: [
          { placementProfileGroupId: "IPHONE_GROUP", platform: "IPHONE_APP_STORE" },
          { placementProfileGroupId: "IPAD_GROUP", platform: "IPAD_APP_STORE" },
          { placementProfileGroupId: "VISION_GROUP", platform: "VISION_PRO_APP_STORE" },
        ],
        placementTypes: [
          {
            placementTypeId: "PRODUCT_PAGE_HEADER_ASSET",
            specMappings: [
              { placementGroupId: "IPHONE_GROUP", specs: ["HEADER_3840"] },
              { placementGroupId: "IPAD_GROUP", specs: ["HEADER_3840", "OTHER"] },
              { placementGroupId: "VISION_GROUP", specs: ["HEADER_3840"] },
            ],
          },
          { placementTypeId: "APP_STORE_SEARCH_RESULTS_ASSET", specMappings: [{ placementGroupId: "IPHONE_GROUP", specs: ["SEARCH"] }] },
        ],
      },
    },
  ];
  assert.deepEqual(placementGroupsFor(refData, "PRODUCT_PAGE_HEADER_ASSET", "HEADER_3840"), ["IPAD_GROUP", "IPHONE_GROUP"]);
  assert.deepEqual(placementGroupsFor(refData, "PRODUCT_PAGE_HEADER_ASSET", "OTHER"), ["IPAD_GROUP"]);
  assert.deepEqual(placementGroupsFor(refData, "APP_STORE_SEARCH_RESULTS_ASSET", null), ["IPHONE_GROUP"]);
});
