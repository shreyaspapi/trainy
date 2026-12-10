// A fake App Store Connect for tests: routes "METHOD /path" to handlers and
// records every request.

import { createClient } from "../lib/client.js";

export const TOKEN = "test.token.value";

/**
 * @param {Record<string, (ctx: {url: URL, body: any, method: string}) => any>} routes
 *   keys like "GET /v1/apps" (exact path) or "GET /v1/apps/*" (prefix)
 */
export function fakeAsc(routes, { dryRun = false } = {}) {
  const requests = [];
  const lines = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body ? { bytes: Buffer.from(/** @type {any} */ (init.body)).length } : undefined;
    requests.push({ method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: init.headers });    const key = `${method} ${url.pathname}`;
    let handler = routes[key];
    if (!handler) {
      const prefix = Object.keys(routes).find((k) => k.endsWith("*") && key.startsWith(k.slice(0, -1)));
      handler = prefix && routes[prefix];
    }
    if (!handler) {
      return new Response(JSON.stringify({ errors: [{ status: "404", code: "NOT_FOUND", title: "no route", detail: key }] }), { status: 404 });
    }
    const out = await handler({ url, body, method });
    if (out instanceof Response) return out;
    if (out === null) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(out), { status: method === "POST" ? 201 : 200, headers: { "Content-Type": "application/json" } });
  };
  const api = createClient({ token: async () => TOKEN, fetchImpl, dryRun, log: (l) => lines.push(l), sleep: async () => {} });
  const writes = () => requests.filter((r) => r.method !== "GET");
  return { api, requests, writes, lines, fetchImpl };
}

export const list = (data, included) => ({ data, ...(included ? { included } : {}), links: {} });
export const one = (data, included) => ({ data, ...(included ? { included } : {}) });

export function ctx(api, extra = {}) {
  const lines = [];
  const warnings = [];
  return {
    api,
    log: (l = "") => lines.push(l),
    warn: (l) => warnings.push(l),
    opts: { version: "1.0", ...extra.opts },
    env: extra.env ?? {},
    lines,
    warnings,
  };
}
