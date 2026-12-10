import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { decodeProtectedHeader, importSPKI, jwtVerify } from "jose";
import { buildJwtParts, ConfigError, createTokenProvider, MAX_TTL_SECONDS, readAuthConfig, signToken } from "../lib/auth.js";

// A throwaway P-256 key, the same kind as an App Store Connect .p8.
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();

test("claims: iss, aud, iat and exp within 20 minutes; header has kid and ES256", () => {
  const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  const { header, payload } = buildJwtParts({ keyId: "ABC123DEFG", issuerId: "issuer-uuid", nowMs });
  assert.deepEqual(header, { alg: "ES256", kid: "ABC123DEFG", typ: "JWT" });
  assert.equal(payload.iss, "issuer-uuid");
  assert.equal(payload.aud, "appstoreconnect-v1");
  assert.equal(payload.iat, nowMs / 1000);
  assert.ok(payload.exp - payload.iat <= MAX_TTL_SECONDS);
  assert.ok(payload.exp > payload.iat);
});

test("refuses a lifetime over 20 minutes", () => {
  assert.throws(() => buildJwtParts({ keyId: "K", issuerId: "I", ttlSeconds: 1201 }), ConfigError);
});

test("signs a token that verifies with the public key", async () => {
  const jwt = await signToken({ keyId: "ABC123DEFG", issuerId: "issuer-uuid", privateKeyPem });
  const header = decodeProtectedHeader(jwt);
  assert.equal(header.alg, "ES256");
  assert.equal(header.kid, "ABC123DEFG");
  const { payload } = await jwtVerify(jwt, await importSPKI(publicKeyPem, "ES256"), {
    audience: "appstoreconnect-v1",
    issuer: "issuer-uuid",
  });
  assert.ok(/** @type {number} */ (payload.exp) - /** @type {number} */ (payload.iat) <= 1200);
});

test("a bad key gives a ConfigError that doesn't echo the key", async () => {
  const bad = "-----BEGIN PRIVATE KEY-----\nnot-a-key-SECRETSTUFF\n-----END PRIVATE KEY-----";
  await assert.rejects(signToken({ keyId: "K", issuerId: "I", privateKeyPem: bad }), (e) => e instanceof ConfigError && !e.message.includes("SECRETSTUFF"));
});

test("token provider reuses the token until a minute before expiry", async () => {
  let now = Date.UTC(2026, 0, 1);
  const get = createTokenProvider({ keyId: "K", issuerId: "I", privateKeyPem, now: () => now });
  const a = await get();
  now += 10 * 60_000;
  assert.equal(await get(), a);
  now += 9 * 60_000; // 19 minutes in: within the last minute
  assert.notEqual(await get(), a);
});

test("missing env vars are named, values never shown", () => {
  assert.throws(
    () => readAuthConfig({ ASC_KEY_ID: "SECRETID", ASC_ISSUER_ID: "" }),
    (e) => e instanceof ConfigError && /ASC_ISSUER_ID/.test(e.message) && /ASC_KEY_PATH/.test(e.message) && !e.message.includes("SECRETID"),
  );
  assert.deepEqual(readAuthConfig({ ASC_KEY_ID: " K ", ASC_ISSUER_ID: "I", ASC_KEY_PATH: "/k.p8" }), { keyId: "K", issuerId: "I", keyPath: "/k.p8" });
});
