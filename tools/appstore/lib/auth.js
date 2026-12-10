// App Store Connect API authentication.
// https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests
//
// The token is an ES256 JWT signed with the team key (AuthKey_XXXX.p8):
//   header  { alg: "ES256", kid: <key id>, typ: "JWT" }
//   payload { iss: <issuer id>, iat, exp (at most 20 minutes after iat), aud: "appstoreconnect-v1" }
//
// Nothing in this file logs the key, the token or a header. Keep it that way.

import { readFile } from "node:fs/promises";
import { SignJWT, importPKCS8 } from "jose";

export const AUDIENCE = "appstoreconnect-v1";
/** Apple rejects tokens that live longer than 20 minutes. */
export const MAX_TTL_SECONDS = 20 * 60;
/** We ask for a little less so clock skew can't push us over. */
export const DEFAULT_TTL_SECONDS = 19 * 60;

export class ConfigError extends Error {}

/**
 * Reads the key settings from the environment. Only names of missing variables
 * ever appear in errors, never values.
 * @param {Record<string, string | undefined>} env
 */
export function readAuthConfig(env) {
  const missing = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_PATH"].filter((k) => !env[k] || !env[k].trim());
  if (missing.length) {
    throw new ConfigError(
      `Missing environment variable(s): ${missing.join(", ")}. ` +
        "Set ASC_KEY_ID (the key ID), ASC_ISSUER_ID (the issuer ID from Users and Access > Integrations) " +
        "and ASC_KEY_PATH (path to the AuthKey_XXXX.p8 file).",
    );
  }
  return { keyId: env.ASC_KEY_ID.trim(), issuerId: env.ASC_ISSUER_ID.trim(), keyPath: env.ASC_KEY_PATH.trim() };
}

/**
 * Builds the JWT header and claims. Pure, so it can be tested without a key.
 * @param {{ keyId: string, issuerId: string, nowMs?: number, ttlSeconds?: number }} opts
 */
export function buildJwtParts({ keyId, issuerId, nowMs = Date.now(), ttlSeconds = DEFAULT_TTL_SECONDS }) {
  if (!keyId || !issuerId) throw new ConfigError("keyId and issuerId are required");
  if (!(ttlSeconds > 0 && ttlSeconds <= MAX_TTL_SECONDS)) {
    throw new ConfigError(`Token lifetime must be between 1 and ${MAX_TTL_SECONDS} seconds`);
  }
  const iat = Math.floor(nowMs / 1000);
  return {
    header: { alg: "ES256", kid: keyId, typ: "JWT" },
    payload: { iss: issuerId, iat, exp: iat + ttlSeconds, aud: AUDIENCE },
  };
}

/**
 * Signs a token with a PKCS#8 PEM private key (the .p8 file's content).
 * @param {{ keyId: string, issuerId: string, privateKeyPem: string, nowMs?: number, ttlSeconds?: number }} opts
 */
export async function signToken({ keyId, issuerId, privateKeyPem, nowMs, ttlSeconds }) {
  const { header, payload } = buildJwtParts({ keyId, issuerId, nowMs, ttlSeconds });
  let key;
  try {
    key = await importPKCS8(privateKeyPem, "ES256");
  } catch {
    // Don't echo the underlying error: some parsers include part of the input.
    throw new ConfigError("Could not read the private key. ASC_KEY_PATH must point to the AuthKey_XXXX.p8 file from App Store Connect.");
  }
  return new SignJWT(payload).setProtectedHeader(header).sign(key);
}

/**
 * Returns a function that hands out a valid token, signing a new one when the
 * cached one has less than a minute left.
 * @param {{ keyId: string, issuerId: string, privateKeyPem: string, now?: () => number }} opts
 */
export function createTokenProvider({ keyId, issuerId, privateKeyPem, now = Date.now }) {
  let token = null;
  let expiresAtMs = 0;
  return async function getToken() {
    if (!token || now() > expiresAtMs - 60_000) {
      const nowMs = now();
      token = await signToken({ keyId, issuerId, privateKeyPem, nowMs });
      expiresAtMs = nowMs + DEFAULT_TTL_SECONDS * 1000;
    }
    return token;
  };
}

/** Reads ASC_* from the environment and the key file, and returns a token provider. */
export async function tokenProviderFromEnv(env = process.env) {
  const { keyId, issuerId, keyPath } = readAuthConfig(env);
  let privateKeyPem;
  try {
    privateKeyPem = await readFile(keyPath, "utf8");
  } catch (e) {
    throw new ConfigError(`Could not read ASC_KEY_PATH (${e.code ?? "error"}). Check that the file exists.`);
  }
  return createTokenProvider({ keyId, issuerId, privateKeyPem });
}
