import { test } from "node:test";
import assert from "node:assert/strict";
import { AscError, buildUrl, formatAscErrors } from "../lib/client.js";
import { redact } from "../lib/log.js";
import { fakeAsc, list, TOKEN } from "./helpers.js";

test("buildUrl joins arrays with commas, drops nulls, keeps full next links", () => {
  const u = new URL(buildUrl("https://api.example", "/v1/apps", { "filter[bundleId]": "in.co.trainy.app", include: ["a", "b"], limit: 200, x: null }));
  assert.equal(u.pathname, "/v1/apps");
  assert.equal(u.searchParams.get("filter[bundleId]"), "in.co.trainy.app");
  assert.equal(u.searchParams.get("include"), "a,b");
  assert.equal(u.searchParams.get("limit"), "200");
  assert.equal(u.searchParams.has("x"), false);
  assert.equal(buildUrl("https://api.example", "https://api.example/v1/apps?cursor=Mg"), "https://api.example/v1/apps?cursor=Mg");
});

test("sends the bearer token but never logs it", async () => {
  const f = fakeAsc({ "GET /v1/apps": () => list([]), "POST /v1/bundleIds": () => ({ data: { id: "B1" } }) });
  await f.api.get("/v1/apps");
  await f.api.post("/v1/bundleIds", { data: {} }, { label: "bundleIds x" });
  assert.equal(f.requests[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.ok(f.lines.every((l) => !l.includes(TOKEN) && !/Authorization/i.test(l)));
  assert.deepEqual(f.lines, ["  POST /v1/bundleIds  bundleIds x"]);
});

test("dry-run prints writes and doesn't send them", async () => {
  const f = fakeAsc({ "GET /v1/apps": () => list([]) }, { dryRun: true });
  await f.api.get("/v1/apps");
  const r = await f.api.post("/v1/bundleIds", { data: {} }, { label: "x" });
  await f.api.patch("/v1/apps/1", { data: {} });
  await f.api.del("/v1/appScreenshots/9");
  assert.equal(r, null);
  assert.deepEqual(f.requests.map((x) => x.method), ["GET"]);
  assert.equal(f.lines.length, 3);
  assert.ok(f.lines.every((l) => l.includes("[dry-run]")));
});

test("Apple errors become AscError with code and detail", async () => {
  const f = fakeAsc({
    "POST /v2/inAppPurchases": () =>
      new Response(
        JSON.stringify({ errors: [{ status: "403", code: "FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED", title: "A required agreement is missing or has expired.", detail: "This request requires an in-effect agreement that has not been signed or has expired." }] }),
        { status: 403 },
      ),
  });
  await assert.rejects(f.api.post("/v2/inAppPurchases", {}), (e) => {
    assert.ok(e instanceof AscError);
    assert.equal(e.status, 403);
    assert.ok(e.isAgreementProblem);
    assert.match(e.message, /FORBIDDEN\.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED/);
    assert.match(e.message, /in-effect agreement/);
    return true;
  });
});

test("formatAscErrors shows the source pointer and associated errors", () => {
  const s = formatAscErrors([
    { status: "409", code: "ENTITY_ERROR.ATTRIBUTE.INVALID", title: "invalid", detail: "too long", source: { pointer: "/data/attributes/description" }, meta: { associatedErrors: { "/v1/x": [{ code: "SUB", detail: "inner" }] } } },
  ]);
  assert.match(s, /\[409\] ENTITY_ERROR\.ATTRIBUTE\.INVALID/);
  assert.match(s, /too long \(at \/data\/attributes\/description\)/);
  assert.match(s, /SUB inner/);
});

test("retries 429 and 5xx, then succeeds", async () => {
  let n = 0;
  const f = fakeAsc({ "GET /v1/apps": () => (++n < 3 ? new Response("", { status: n === 1 ? 429 : 503 }) : list([{ id: "1" }])) });
  const r = await f.api.get("/v1/apps");
  assert.equal(r.data[0].id, "1");
  assert.equal(n, 3);
});

test("getAll follows links.next and merges included", async () => {
  const f = fakeAsc({
    "GET /v1/territories": ({ url }) =>
      url.searchParams.get("cursor")
        ? { data: [{ id: "USA" }], included: [{ type: "x", id: "2" }], links: {} }
        : { data: [{ id: "IND" }], included: [{ type: "x", id: "1" }], links: { next: "https://api.appstoreconnect.apple.com/v1/territories?cursor=AA&limit=200" } },
  });
  const r = await f.api.getAll("/v1/territories");
  assert.deepEqual(r.data.map((d) => d.id), ["IND", "USA"]);
  assert.equal(r.included.length, 2);
  assert.equal(f.requests[0].query.limit, "200");
});

test("getOrNull returns null on 404 and on empty data", async () => {
  const f = fakeAsc({ "GET /v1/apps/1/appAvailabilityV2": () => ({ data: null }) });
  assert.equal(await f.api.getOrNull("/v1/apps/1/appAvailabilityV2"), null);
  assert.equal(await f.api.getOrNull("/v1/nothing"), null);
});

test("redact removes tokens, keys and signed URL parameters", () => {
  const jwt = "eyJhbGciOiJFUzI1NiJ9.eyJpc3MiOiJ4In0.c2lnbmF0dXJlLXBhcnQ";
  const out = redact(`Bearer abc.def ${jwt} -----BEGIN PRIVATE KEY-----\nAAA\n-----END PRIVATE KEY----- https://x/y?X-Amz-Signature=deadbeef&a=1`);
  assert.ok(!out.includes("abc.def"));
  assert.ok(!out.includes(jwt));
  assert.ok(!out.includes("AAA"));
  assert.ok(!out.includes("deadbeef"));
});
