// Output helpers. Everything printed goes through redact() as a last line of
// defence, even though nothing should ever hand it a token or a key.

const PATTERNS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer [redacted]"],
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+/g, "[redacted-jwt]"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[redacted-key]"],
  [/([?&](X-Amz-[A-Za-z-]+|Signature|sig|token)=)[^&\s]+/gi, "$1[redacted]"],
];

export function redact(text) {
  let out = String(text);
  for (const [re, rep] of PATTERNS) out = out.replace(re, /** @type {string} */ (rep));
  return out;
}

export function createLogger({ out = (s) => process.stdout.write(s + "\n"), err = (s) => process.stderr.write(s + "\n") } = {}) {
  const warnings = [];
  return {
    log: (line = "") => out(redact(line)),
    warn: (line) => {
      warnings.push(line);
      err(redact(`WARNING: ${line}`));
    },
    error: (line) => err(redact(line)),
    warnings,
  };
}
