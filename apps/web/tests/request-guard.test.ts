import { describe, expect, it } from "vitest";
import { verifyRequestOriginAndHost } from "../src/lib/request-guard";

const B = "http://127.0.0.1:3100";
const req = (path: string, method: string, headers: Record<string, string> = {}) => ({
  method,
  url: `${B}${path}`,
  headers: new Headers({ host: "127.0.0.1:3100", ...headers }),
});
const JSON_BODY = { "content-type": "application/json", "content-length": "10" };
const status = (r: ReturnType<typeof verifyRequestOriginAndHost>) => (r.ok ? 200 : r.status);

describe("host allowlist (DNS rebinding)", () => {
  it("rejects a foreign Host (P06)", () => {
    expect(
      status(verifyRequestOriginAndHost(req("/api/trades", "GET", { host: "evil.example:3100" }))),
    ).toBe(400);
  });
  it("accepts the three loopback names (P07)", () => {
    for (const host of ["localhost:3100", "127.0.0.1:3100", "[::1]:3100", "localhost"])
      expect(status(verifyRequestOriginAndHost(req("/api/trades", "GET", { host })))).toBe(200);
  });
  it("rejects look-alike hosts", () => {
    for (const host of [
      "localhost.evil.example:3100",
      "127.0.0.1.evil.example",
      "evil.example#localhost",
    ])
      expect(status(verifyRequestOriginAndHost(req("/api/trades", "GET", { host })))).toBe(400);
  });
});

describe("cross-site writes (CSRF)", () => {
  it("rejects a cross-site text/plain write (P01)", () => {
    const r = verifyRequestOriginAndHost(
      req("/api/notes", "POST", {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
        "content-type": "text/plain",
        "content-length": "10",
      }),
    );
    expect(status(r)).toBe(403);
  });
  it("accepts all three loopback origins on the own port (P02)", () => {
    for (const origin of ["http://127.0.0.1:3100", "http://localhost:3100", "http://[::1]:3100"])
      expect(
        status(verifyRequestOriginAndHost(req("/api/notes", "POST", { origin, ...JSON_BODY }))),
      ).toBe(200);
  });
  it("accepts a write without Origin (curl, same-origin GET-less tools)", () => {
    expect(status(verifyRequestOriginAndHost(req("/api/notes", "POST", JSON_BODY)))).toBe(200);
  });
  it("rejects the second app on :3000 and Origin: null (P02b)", () => {
    expect(
      status(
        verifyRequestOriginAndHost(
          req("/api/notes", "POST", {
            origin: "http://localhost:3000",
            "sec-fetch-site": "same-site",
            ...JSON_BODY,
          }),
        ),
      ),
    ).toBe(403);
    expect(
      status(
        verifyRequestOriginAndHost(req("/api/notes", "POST", { origin: "null", ...JSON_BODY })),
      ),
    ).toBe(403);
  });
  it("rejects a foreign origin on a bodyless POST and on DELETE (P03, P04)", () => {
    for (const [path, method] of [
      ["/api/demo", "POST"],
      ["/api/attachments/x", "DELETE"],
    ] as const)
      expect(
        status(verifyRequestOriginAndHost(req(path, method, { origin: "https://evil.example" }))),
      ).toBe(403);
  });
  it("lets a bodyless POST without Origin through (POST /api/demo)", () => {
    expect(status(verifyRequestOriginAndHost(req("/api/demo", "POST")))).toBe(200);
  });
  it("accepts same-origin and none Sec-Fetch-Site", () => {
    for (const s of ["same-origin", "none"])
      expect(
        status(
          verifyRequestOriginAndHost(
            req("/api/notes", "POST", { "sec-fetch-site": s, ...JSON_BODY }),
          ),
        ),
      ).toBe(200);
  });
});

describe("content type of JSON write routes", () => {
  it("rejects text/plain with a body from the same origin (P05)", () => {
    const r = verifyRequestOriginAndHost(
      req("/api/notes", "POST", { "content-type": "text/plain", "content-length": "10" }),
    );
    expect(status(r)).toBe(415);
  });
  it("allows multipart on the attachment and CSV upload routes", () => {
    for (const path of ["/api/attachments", "/api/market-data/csv"])
      expect(
        status(
          verifyRequestOriginAndHost(
            req(path, "POST", {
              "content-type": "multipart/form-data; boundary=x",
              "content-length": "99",
            }),
          ),
        ),
      ).toBe(200);
  });
});

describe("cross-site reads of export and cache-writing routes (P41)", () => {
  it("rejects cross-site navigation", () => {
    for (const path of ["/api/export?format=csv", "/api/news-week", "/api/market-context"])
      expect(
        status(
          verifyRequestOriginAndHost(
            req(path, "GET", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" }),
          ),
        ),
      ).toBe(403);
  });
  it("allows a same-origin fetch and a typed URL", () => {
    for (const s of ["same-origin", "none"])
      expect(
        status(
          verifyRequestOriginAndHost(req("/api/export?format=csv", "GET", { "sec-fetch-site": s })),
        ),
      ).toBe(200);
  });
  it("does not block cross-site GETs of ordinary routes by fetch metadata alone", () => {
    expect(
      status(
        verifyRequestOriginAndHost(req("/api/trades", "GET", { "sec-fetch-site": "cross-site" })),
      ),
    ).toBe(200);
  });
});
