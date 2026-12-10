// A small App Store Connect API client.
// https://developer.apple.com/documentation/appstoreconnectapi
//
// Rules this file keeps:
//  - It never logs the Authorization header, the token, or upload URLs.
//  - Logged lines name only the method, the path (resource types and ids) and statuses.
//  - In dry-run mode every write is printed and skipped; reads still happen.

export const API_BASE = "https://api.appstoreconnect.apple.com";

/** An error response from App Store Connect, with Apple's error objects kept intact. */
export class AscError extends Error {
  /**
   * @param {string} method
   * @param {string} path
   * @param {number} status
   * @param {Array<{status?: string, code?: string, title?: string, detail?: string, source?: any}>} errors
   */
  constructor(method, path, status, errors) {
    super(`${method} ${path} failed with HTTP ${status}\n${formatAscErrors(errors)}`);
    this.method = method;
    this.path = path;
    this.status = status;
    this.errors = errors;
  }

  /** True when any of Apple's error codes or details mention agreements (Paid Apps etc). */
  get isAgreementProblem() {
    return this.errors.some((e) => /AGREEMENT/i.test(e.code ?? "") || /agreement/i.test(e.detail ?? ""));
  }

  hasCode(pattern) {
    return this.errors.some((e) => (e.code ?? "").includes(pattern));
  }
}

/** Prints Apple's errors as readable lines: status, code, detail and the offending field. */
export function formatAscErrors(errors) {
  if (!errors?.length) return "  (no error details in the response)";
  return errors
    .map((e) => {
      const where = e.source?.pointer ? ` (at ${e.source.pointer})` : e.source?.parameter ? ` (parameter ${e.source.parameter})` : "";
      const lines = [`  - [${e.status ?? "?"}] ${e.code ?? "UNKNOWN"}: ${e.title ?? ""}`.trimEnd()];
      if (e.detail) lines.push(`    ${e.detail}${where}`);
      else if (where) lines.push(`   ${where}`);
      const assoc = e.meta?.associatedErrors;
      if (assoc && typeof assoc === "object") {
        for (const [k, list] of Object.entries(assoc)) {
          for (const a of /** @type {any[]} */ (list)) lines.push(`    > ${k}: ${a.code ?? ""} ${a.detail ?? ""}`.trimEnd());
        }
      }
      return lines.join("\n");
    })
    .join("\n");
}

/**
 * Builds a request URL. Arrays become comma-separated values (Apple's convention
 * for filter[...] and include). Null and undefined values are left out.
 * @param {string} base
 * @param {string} path  a path like /v1/apps, or a full URL from links.next
 * @param {Record<string, any>} [query]
 */
export function buildUrl(base, path, query) {
  const url = new URL(/^https?:\/\//.test(path) ? path : base + path);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === null || v === undefined) continue;
    url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  return url.toString();
}

/** Path without host or query, for log lines. */
function pathOf(urlOrPath) {
  if (/^https?:\/\//.test(urlOrPath)) return new URL(urlOrPath).pathname;
  return urlOrPath.split("?")[0];
}

/** Indexes a JSON:API `included` array by "type:id". */
export function indexIncluded(included) {
  const map = new Map();
  for (const r of included ?? []) map.set(`${r.type}:${r.id}`, r);
  return map;
}

/** The id of a to-one relationship, or null. */
export function relId(resource, name) {
  return resource?.relationships?.[name]?.data?.id ?? null;
}

/** JSON:API resource identifier. */
export const ref = (type, id) => ({ data: { type, id } });

/**
 * @typedef {object} Client
 * @property {boolean} dryRun
 * @property {typeof fetch} rawFetch  unauthenticated fetch, for pre-signed upload URLs
 * @property {(path: string, query?: Record<string, any>) => Promise<any>} get
 * @property {(path: string, query?: Record<string, any>) => Promise<any>} getOrNull  null on 404
 * @property {(path: string, query?: Record<string, any>, opts?: {max?: number}) => Promise<{data: any[], included: any[]}>} getAll
 * @property {(path: string, body: any, opts?: {label?: string, quiet?: boolean}) => Promise<any>} post
 * @property {(path: string, body: any, opts?: {label?: string, quiet?: boolean}) => Promise<any>} patch
 * @property {(path: string, opts?: {label?: string, quiet?: boolean}) => Promise<any>} del
 */

/**
 * @param {{
 *   token: () => Promise<string>,
 *   fetchImpl?: typeof fetch,
 *   dryRun?: boolean,
 *   log?: (line: string) => void,
 *   baseUrl?: string,
 *   retries?: number,
 *   sleep?: (ms: number) => Promise<void>,
 * }} opts
 * @returns {Client}
 */
export function createClient({
  token,
  fetchImpl = fetch,
  dryRun = false,
  log = (l) => console.log(l),
  baseUrl = API_BASE,
  retries = 4,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  async function request(method, path, { query, body } = /** @type {{query?: any, body?: any}} */ ({})) {
    const url = buildUrl(baseUrl, path, query);
    const shortPath = pathOf(url);
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${await token()}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const wait = Math.min(30_000, 1000 * 2 ** attempt);
        log(`  ${method} ${shortPath} -> HTTP ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
        await sleep(wait);
        continue;
      }
      if (res.status === 204) return null;
      const text = await res.text();
      let json = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
      if (!res.ok) {
        const errors = json?.errors ?? [
          { status: String(res.status), code: `HTTP_${res.status}`, title: "Unexpected response", detail: text.slice(0, 300) },
        ];
        throw new AscError(method, shortPath, res.status, errors);
      }
      return json;
    }
  }

  async function write(method, path, body, { label = "", quiet = false } = {}) {
    const line = `${method} ${pathOf(path)}${label ? `  ${label}` : ""}`;
    if (dryRun) {
      if (!quiet) log(`  [dry-run] would ${line}`);
      return null;
    }
    if (!quiet) log(`  ${line}`);
    return request(method, path, { body });
  }

  return {
    dryRun,
    rawFetch: fetchImpl,
    get: (path, query) => request("GET", path, { query }),
    async getOrNull(path, query) {
      try {
        const res = await request("GET", path, { query });
        return res?.data ? res : null;
      } catch (e) {
        if (e instanceof AscError && e.status === 404) return null;
        throw e;
      }
    },
    async getAll(path, query = {}, { max = 10_000 } = {}) {
      // Pass limit: null for relationships that reject a limit parameter.
      const q = { limit: 200, ...query };
      if (q.limit == null) delete q.limit;
      let res = await request("GET", path, { query: q });
      const data = [...(res?.data ?? [])];
      const included = [...(res?.included ?? [])];
      while (res?.links?.next && data.length < max) {
        res = await request("GET", res.links.next);
        data.push(...(res?.data ?? []));
        included.push(...(res?.included ?? []));
      }
      return { data, included };
    },
    post: (path, body, opts) => write("POST", path, body, opts),
    patch: (path, body, opts) => write("PATCH", path, body, opts),
    del: (path, opts) => write("DELETE", path, undefined, opts),
  };
}
