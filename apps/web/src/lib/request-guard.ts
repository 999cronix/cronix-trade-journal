/**
 * Request guard for a journal that only ever talks to its own browser tab on loopback.
 * Pure (no Node APIs) so the edge middleware and the route-handler wrapper can share it.
 */
export type GuardResult = { ok: true } | { ok: false; status: 400 | 403 | 415; reason: string };

const HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Reads that export private data or write caches: never reachable by a foreign page. */
const GUARDED_READS = ["/api/export", "/api/news-week", "/api/market-context"];
/** Writes that are not JSON. */
const NON_JSON_WRITES = ["/api/attachments", "/api/market-data/csv"];

const deny = (status: 400 | 403 | 415, reason: string): GuardResult => ({
  ok: false,
  status,
  reason,
});
const portOf = (host: string) => /:(\d+)$/.exec(host)?.[1] ?? "";

export function verifyRequestOriginAndHost(req: {
  method: string;
  url: string;
  headers: Headers;
}): GuardResult {
  const url = new URL(req.url);
  // Browsers and HTTP/1.1 clients always send Host; only synthetic requests lack it.
  const sentHost = req.headers.get("host");
  const host = sentHost ?? url.host;
  if (sentHost !== null && !HOST.test(sentHost)) return deny(400, "Host not allowed");
  const method = req.method.toUpperCase();
  const path = url.pathname;
  const site = req.headers.get("sec-fetch-site");

  if (WRITES.has(method)) {
    if (site && site !== "same-origin" && site !== "none") return deny(403, "Cross-site request");
    const origin = req.headers.get("origin");
    if (origin !== null) {
      let parsed: URL;
      try {
        parsed = new URL(origin);
      } catch {
        return deny(403, "Origin not allowed");
      }
      const originPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
      const hostPort = portOf(host) || originPort;
      if (!LOOPBACK_NAMES.has(parsed.hostname) || originPort !== hostPort)
        return deny(403, "Origin not allowed");
    }
    const hasBody =
      Number(req.headers.get("content-length") ?? 0) > 0 || req.headers.has("transfer-encoding");
    const jsonRoute = !NON_JSON_WRITES.some((p) => path === p || path.startsWith(`${p}/`));
    if (hasBody && jsonRoute) {
      const type = (req.headers.get("content-type") ?? "").trim().toLowerCase();
      if (!type.startsWith("application/json")) return deny(415, "JSON body required");
    }
  } else if (GUARDED_READS.some((p) => path === p || path.startsWith(`${p}/`))) {
    const navigate = req.headers.get("sec-fetch-mode") === "navigate";
    if (site === "cross-site" || (navigate && site && site !== "same-origin" && site !== "none"))
      return deny(403, "Cross-site request");
  }
  return { ok: true };
}
