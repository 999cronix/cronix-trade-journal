import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const jar = vi.hoisted(() => ({
  values: new Map<string, string>(),
  lastSet: undefined as
    undefined | { name: string; value: string; options: Record<string, unknown> },
  deleted: [] as string[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.values.has(name) ? { value: jar.values.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      jar.values.set(name, value);
      jar.lastSet = { name, value, options };
    },
    delete: (name: string) => {
      jar.values.delete(name);
      jar.deleted.push(name);
    },
  }),
}));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-api-security-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, trades, accounts } = await import("../src/db");
const validation = await import("../src/server/validation");
const { handler, ok } = await import("../src/server/api");
const auth = await import("../src/server/auth");

const B = "http://127.0.0.1:3100";
const json = (path: string, method: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${B}${path}`, {
    method,
    headers: { "content-type": "application/json", host: "127.0.0.1:3100", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const idParams = (id: string) => ({ params: Promise.resolve({ id }) });
const dateParams = (date: string) => ({ params: Promise.resolve({ date }) });
/** Pull-based like a real socket: chunks only exist once the reader asks for them. */
const stream = (chunks: Uint8Array[]) => {
  let next = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (next < chunks.length) controller.enqueue(chunks[next++]!);
      else controller.close();
    },
  });
};

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  jar.values.clear();
  jar.deleted.length = 0;
  jar.lastSet = undefined;
});

describe("readJsonBody", () => {
  const { readJsonBody } = validation;
  it("returns a plain object", async () => {
    expect(await readJsonBody(json("/api/x", "POST", { a: 1 }))).toEqual({ a: 1 });
  });
  it("answers broken JSON with a fixed text, never the parser message (P23)", async () => {
    const error = await readJsonBody(json("/api/x", "POST", "{bad")).catch((e) => e);
    expect(error).toMatchObject({ status: 400, message: "Invalid JSON body" });
  });
  it("rejects null, arrays and scalars as a body", async () => {
    for (const body of ["null", "[1]", "5", '"x"', ""])
      await expect(readJsonBody(json("/api/x", "POST", body))).rejects.toMatchObject({
        status: 400,
      });
  });
  it("stops reading a stream without Content-Length at the limit (413)", async () => {
    const chunk = new Uint8Array(512 * 1024).fill(97);
    const request = new Request(`${B}/api/x`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream([chunk, chunk, chunk, chunk]),
      duplex: "half",
    } as RequestInit);
    await expect(readJsonBody(request)).rejects.toMatchObject({ status: 413 });
  });
  it("refuses a declared oversize body before reading it", async () => {
    const request = json("/api/x", "POST", "{}", { "content-length": "5000000" });
    await expect(readJsonBody(request)).rejects.toMatchObject({ status: 413 });
  });
  it("honours a larger explicit limit", async () => {
    const big = { content: "a".repeat(1_500_000) };
    await expect(readJsonBody(json("/api/x", "POST", big))).rejects.toMatchObject({ status: 413 });
    const parsed = await readJsonBody(json("/api/x", "POST", big), { maxBytes: 3_000_000 });
    expect((parsed.content as string).length).toBe(1_500_000);
  });
  it("accepts an empty body only when optional", async () => {
    await expect(readJsonBody(json("/api/x", "POST", ""))).rejects.toMatchObject({ status: 400 });
    expect(await readJsonBody(json("/api/x", "POST", ""), { optional: true })).toEqual({});
  });
  it("strips prototype-pollution keys at every depth (P21)", async () => {
    const raw =
      '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"a":{"__proto__":{"p":1},"keep":[{"prototype":1,"b":2}]}}';
    const body = await readJsonBody(json("/api/x", "POST", raw));
    expect(body).toEqual({ a: { keep: [{ b: 2 }] } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("rejects absurdly deep nesting instead of overflowing the stack", async () => {
    const deep = "[".repeat(5000) + "]".repeat(5000);
    await expect(readJsonBody(json("/api/x", "POST", `{"a":${deep}}`))).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("shared field validators", () => {
  const { text, finite, validDate, oneOf } = validation;
  it("text enforces type and length", () => {
    expect(text("abc", 3)).toBe(true);
    expect(text("abcd", 3)).toBe(false);
    expect(text(5, 3)).toBe(false);
  });
  it("finite rejects NaN, Infinity and strings", () => {
    expect(finite(1.5)).toBe(true);
    expect(finite(Number.NaN)).toBe(false);
    expect(finite(Infinity)).toBe(false);
    expect(finite("1")).toBe(false);
  });
  it("validDate only accepts real calendar days", () => {
    expect(validDate("2026-02-28")).toBe(true);
    expect(validDate("2026-02-30")).toBe(false);
    expect(validDate("2026-2-3")).toBe(false);
  });
  it("oneOf narrows to the allowed list", () => {
    expect(oneOf("fifo", ["fifo", "lifo"] as const)).toBe(true);
    expect(oneOf("xyz", ["fifo", "lifo"] as const)).toBe(false);
    expect(oneOf("__proto__", ["fifo"] as const)).toBe(false);
  });
});

describe("handler error envelope and security log", () => {
  const logPath = join(scratch, "security.log");
  const lines = () =>
    existsSync(logPath) ? readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean) : [];

  it("hides internals of unexpected errors and stays uncacheable (SEC-48, API-12, API-22)", async () => {
    const res = await handler(() => {
      throw new Error("SQLITE_ERROR near /Users/example/secret.db CANARY-7f3a");
    })();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "Internal request error.",
      code: "INTERNAL_ERROR",
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
  it("keeps the message of expected request errors and marks them uncacheable", async () => {
    const res = await handler(() => {
      throw new validation.RequestError("Enter a folder name.");
    })();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Enter a folder name.");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
  it("sends a 413 for an oversize body through the wrapper", async () => {
    const { POST } = await import("../src/app/api/notes/route");
    const res = await POST(json("/api/notes", "POST", { content: "a".repeat(1_200_000) }));
    expect(res.status).toBe(413);
  });
  it("logs rejected hosts, 500s and failed logins without any payload (SEC-49, PRIV-12)", async () => {
    vi.stubEnv("JOURNAL_PASSWORD", "canary-pw");
    await handler((_request: Request) => ok({}))(
      new Request(`${B}/api/trades?q=CANARY-7f3a`, { headers: { host: "evil.example" } }),
    );
    await handler(
      (_request: Request) => {
        throw new Error("boom CANARY-7f3a canary-pw");
      },
      { public: true },
    )(json("/api/notes?q=CANARY-7f3a", "POST", { note: "CANARY-7f3a" }));
    const { POST } = await import("../src/app/api/auth/route");
    await POST(json("/api/auth", "POST", { password: "canary-pw-wrong CANARY-7f3a" }));
    const entries = lines();
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const text = entries.join("\n");
    expect(text).not.toMatch(/CANARY-7f3a|canary-pw/);
    const parsed = entries.map((l) => JSON.parse(l) as Record<string, string>);
    for (const entry of parsed) {
      expect(Date.parse(entry.ts!)).not.toBeNaN();
      expect(entry.event).toBeTruthy();
      expect(entry.route).toMatch(/^(\/api\/|\?$)/);
    }
    expect(parsed.map((p) => p.event)).toEqual(
      expect.arrayContaining(["request-rejected", "server-error", "login-failed"]),
    );
    expect(statSync(logPath).mode & 0o777).toBe(0o600);
  });
  it("rotates the log at 1 MB", async () => {
    const { logSecurityEvent } = await import("../src/server/security-log");
    for (let i = 0; i < 4000; i++)
      logSecurityEvent({ event: "server-error", route: `/api/${"x".repeat(300)}`, method: "GET" });
    expect(existsSync(`${logPath}.1`)).toBe(true);
    expect(statSync(logPath).size).toBeLessThan(1_100_000);
  });
});

describe("route input validation", () => {
  it("notes: broken JSON gives 400 with fixed text (P23)", async () => {
    const { POST } = await import("../src/app/api/notes/route");
    const res = await POST(json("/api/notes", "POST", "{bad"));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Invalid JSON body" });
  });
  it("notes: wrong field types give 400 instead of being stored (API-13)", async () => {
    const { POST } = await import("../src/app/api/notes/route");
    for (const body of [
      { title: 5 },
      { content: 5 },
      { tags: "x" },
      { tags: [1] },
      { folderId: 3 },
    ])
      expect((await POST(json("/api/notes", "POST", body))).status).toBe(400);
  });
  it("notes: patch/delete of an unknown id is 404 and bad types are 400 (API-08/09)", async () => {
    const { POST } = await import("../src/app/api/notes/route");
    const { PATCH, DELETE } = await import("../src/app/api/notes/[id]/route");
    expect((await DELETE(json("/api/notes/nope", "DELETE", ""), idParams("nope"))).status).toBe(
      404,
    );
    expect(
      (await PATCH(json("/api/notes/nope", "PATCH", { title: "x" }), idParams("nope"))).status,
    ).toBe(404);
    const { id } = await (await POST(json("/api/notes", "POST", { title: "ok" }))).json();
    expect((await PATCH(json("/x", "PATCH", { title: 5 }), idParams(id))).status).toBe(400);
    expect((await PATCH(json("/x", "PATCH", { title: "fine" }), idParams(id))).status).toBe(200);
    expect((await DELETE(json("/x", "DELETE", ""), idParams(id))).status).toBe(200);
  });
  it("folders: name must be a string (API-13)", async () => {
    const { POST } = await import("../src/app/api/folders/route");
    expect((await POST(json("/api/folders", "POST", { name: 123 }))).status).toBe(400);
    expect((await POST(json("/api/folders", "POST", "{bad"))).status).toBe(400);
  });
  it("playbooks: types and unknown ids (API-13, API-08)", async () => {
    const { POST } = await import("../src/app/api/playbooks/route");
    const { PATCH, DELETE } = await import("../src/app/api/playbooks/[id]/route");
    for (const body of [{ name: 123 }, { name: "x", rules: "no" }, { name: "x", rules: [1] }])
      expect((await POST(json("/api/playbooks", "POST", body))).status).toBe(400);
    const created = await POST(json("/api/playbooks", "POST", { name: "pb", rules: ["a"] }));
    expect(created.status).toBe(200);
    expect((await PATCH(json("/x", "PATCH", { name: 5 }), idParams("nope"))).status).toBe(404);
    expect((await DELETE(json("/x", "DELETE", ""), idParams("nope"))).status).toBe(404);
  });
  it("journal day: note must be a string, JSON null is 400 (API-11/12)", async () => {
    const { PUT } = await import("../src/app/api/journal/[date]/route");
    expect((await PUT(json("/x", "PUT", { note: 123 }), dateParams("2026-01-01"))).status).toBe(
      400,
    );
    expect((await PUT(json("/x", "PUT", "null"), dateParams("2026-01-01"))).status).toBe(400);
    expect((await PUT(json("/x", "PUT", { note: "fine" }), dateParams("2026-01-01"))).status).toBe(
      200,
    );
  });
  it("accounts: enums and unknown ids (API-13/14)", async () => {
    const { POST } = await import("../src/app/api/accounts/route");
    const { PATCH, DELETE } = await import("../src/app/api/accounts/[id]/route");
    const { POST: action } = await import("../src/app/api/accounts/[id]/actions/route");
    for (const body of [
      { name: 123, kind: "manual" },
      { name: "a", kind: "bogus" },
      { name: "a", kind: 9 },
      { name: "a", kind: "manual", profitCalcMethod: "xyz" },
      { name: "a", kind: "manual", currency: 42 },
      { name: "a", kind: "manual", initialBalance: "5" },
    ])
      expect((await POST(json("/api/accounts", "POST", body))).status).toBe(400);
    const created = await POST(json("/api/accounts", "POST", { name: "acc", kind: "manual" }));
    expect(created.status).toBe(200);
    const { id } = await created.json();
    expect(
      (await PATCH(json("/x", "PATCH", { profitCalcMethod: "xyz", currency: 42 }), idParams(id)))
        .status,
    ).toBe(400);
    expect(
      (await PATCH(json("/x", "PATCH", { profitCalcMethod: "lifo" }), idParams(id))).status,
    ).toBe(200);
    expect((await action(json("/x", "POST", { action: "explode" }), idParams(id))).status).toBe(
      400,
    );
    expect((await action(json("/x", "POST", { action: 5 }), idParams(id))).status).toBe(400);
    expect((await DELETE(json("/x", "DELETE", ""), idParams("nope"))).status).toBe(404);
    expect((await DELETE(json("/x", "DELETE", ""), idParams(id))).status).toBe(200);
  });
  it("bulk: key list is bounded and typed (API-15)", async () => {
    const { POST } = await import("../src/app/api/trades/bulk/route");
    const many = Array.from({ length: 2001 }, (_, i) => `k${i}`);
    expect((await POST(json("/x", "POST", { keys: many, action: "review" }))).status).toBe(400);
    expect((await POST(json("/x", "POST", { keys: [1, 2], action: "tag", tag: 5 }))).status).toBe(
      400,
    );
    expect((await POST(json("/x", "POST", { keys: ["a"], action: "tag", tag: 5 }))).status).toBe(
      400,
    );
    expect((await POST(json("/x", "POST", { keys: ["a"], action: "nope" }))).status).toBe(400);
    expect((await POST(json("/x", "POST", { keys: ["a"], action: "review" }))).status).toBe(200);
  });
  it("settings: prototype-pollution body leaves no trace (P21)", async () => {
    const { PATCH, GET } = await import("../src/app/api/settings/route");
    const res = await PATCH(
      json(
        "/api/settings",
        "PATCH",
        '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}',
      ),
    );
    expect(res.status).toBe(200);
    expect(JSON.stringify(await (await GET()).json())).not.toContain("polluted");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("settings: disableExternalMarketFetch must be boolean and defaults off", async () => {
    const { PATCH, GET } = await import("../src/app/api/settings/route");
    const read = async () => (await (await GET()).json()).disableExternalMarketFetch;
    expect(await read()).toBe(false);
    expect((await PATCH(json("/x", "PATCH", { disableExternalMarketFetch: "yes" }))).status).toBe(
      400,
    );
    expect((await PATCH(json("/x", "PATCH", { disableExternalMarketFetch: true }))).status).toBe(
      200,
    );
    expect(await read()).toBe(true);
    await PATCH(json("/x", "PATCH", { disableExternalMarketFetch: false }));
  });
  it("every body-reading route goes through the shared reader", async () => {
    const { execSync } = await import("node:child_process");
    const out = execSync(
      `grep -rln --include=route.ts "request.json()" ${join(__dirname, "../src/app/api")} || true`,
    ).toString();
    const left = out.split("\n").filter(Boolean);
    expect(left).toEqual([]);
  });
});

describe("knowledge search stays syntactically safe (P19)", () => {
  it("hostile FTS operators never raise a SQLite error", async () => {
    const { selectKnowledge } = await import("../src/server/kb-index");
    expect(() =>
      selectKnowledge({ terms: ['" OR * NEAR('], signals: [], cls: "futures" as never }),
    ).not.toThrow();
  });
});

describe("attachments", () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("<html><script>alert(1)</script>"),
  ]);
  const upload = (file: Blob, name: string, extra: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("type", "day");
    form.set("id", "2026-01-01");
    for (const [k, v] of Object.entries(extra)) form.set(k, v);
    form.set("file", file, name);
    return new Request(`${B}/api/attachments`, {
      method: "POST",
      headers: { host: "127.0.0.1:3100" },
      body: form,
    });
  };
  it("serves attachments sandboxed with encoded filename (P14)", async () => {
    const { POST } = await import("../src/app/api/attachments/route");
    const { GET } = await import("../src/app/api/attachments/[id]/route");
    const res = await POST(upload(new Blob([png]), "../../evil.html"));
    expect(res.status).toBe(200);
    const { id } = await res.json();
    const got = await GET(new Request(`${B}/api/attachments/${id}`), idParams(id));
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(got.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(got.headers.get("content-disposition")).toContain("..%2F..%2Fevil.html");
  });
  it("rejects SVG, disguised HTML and files without magic bytes (P12/P13)", async () => {
    const { POST } = await import("../src/app/api/attachments/route");
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    for (const [content, name] of [
      [svg, "x.svg"],
      ["<html><script>alert(1)</script>", "x.png"],
      ["plain", "x.bin"],
    ] as const)
      expect((await POST(upload(new Blob([content]), name))).status).toBe(400);
  });
  it("rejects a 9.5 MB upload (P15)", async () => {
    const { POST } = await import("../src/app/api/attachments/route");
    const res = await POST(upload(new Blob([Buffer.alloc(9_500_000)]), "big.bin"));
    expect([400, 413]).toContain(res.status);
  });
  it("cuts a chunked upload without Content-Length at the limit (P37)", async () => {
    const { POST } = await import("../src/app/api/attachments/route");
    const chunk = new Uint8Array(1024 * 1024).fill(1);
    const request = new Request(`${B}/api/attachments`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x", host: "127.0.0.1:3100" },
      body: stream(Array.from({ length: 30 }, () => chunk)),
      duplex: "half",
    } as RequestInit);
    expect((await POST(request)).status).toBe(413);
  });
  it("answers DELETE of an unknown attachment with 404 (API-09)", async () => {
    const { DELETE } = await import("../src/app/api/attachments/[id]/route");
    expect((await DELETE(json("/x", "DELETE", ""), idParams("nope"))).status).toBe(404);
  });
  it("keeps the outlook owner type working", async () => {
    const { POST } = await import("../src/app/api/attachments/route");
    const res = await POST(upload(new Blob([png]), "a.png", { type: "outlook", id: "missing" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Attachment owner not found." });
  });
});

describe("CSV export neutralises spreadsheet formulas (P42)", () => {
  it("prefixes formula cells with an apostrophe", async () => {
    db.insert(accounts)
      .values({ id: "acc1", name: "a", kind: "manual", createdAt: "x" } as never)
      .run();
    db.insert(trades)
      .values({
        key: "acc1:t1",
        accountId: "acc1",
        symbol: "=cmd|' /C calc'!A0",
        direction: "long",
        status: "win",
        openedAt: "2026-01-01T00:00:00Z",
        closedAt: "2026-01-01T01:00:00Z",
        quantity: 1,
        openQuantity: 0,
        avgEntry: 1,
        avgExit: 2,
        grossPnl: 1,
        fees: 0,
        netPnl: 1,
        executionCount: 2,
        executionIdsJson: "[]",
        exitsJson: "[]",
        notes: '=HYPERLINK("http://x","y")',
        tagsJson: '["+tag"]',
      })
      .run();
    const { GET } = await import("../src/app/api/export/route");
    const csv = await (await GET(new Request(`${B}/api/export?format=csv`))).text();
    expect(csv).not.toMatch(/(^|,)"?=/m);
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv).toContain(`'=cmd`);
    // plain negative numbers are numbers, not formulas
  });
});

describe("optional password hardening", () => {
  const login = async (password: string) => {
    const { POST } = await import("../src/app/api/auth/route");
    return POST(json("/api/auth", "POST", { password }));
  };
  it("sets a strict, random, expiring session cookie and revokes it on logout (P34)", async () => {
    vi.stubEnv("JOURNAL_PASSWORD", "test-secret");
    const first = await login("test-secret");
    expect(first.status).toBe(200);
    const set1 = jar.lastSet!;
    expect(set1.options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/" });
    expect(set1.options.maxAge).toBeLessThanOrEqual(60 * 60 * 24 * 30);
    await login("test-secret");
    expect(jar.lastSet!.value).not.toBe(set1.value);
    expect(set1.value).toMatch(/^[0-9a-f]{64}$/);

    const probe = () => handler(() => ok({ data: true }))();
    jar.values.set(auth.AUTH_COOKIE, set1.value);
    expect((await probe()).status).toBe(200);
    const { DELETE } = await import("../src/app/api/auth/route");
    const out = await DELETE();
    expect(out.status).toBe(200);
    expect(jar.deleted).toContain(auth.AUTH_COOKIE);
    jar.values.set(auth.AUTH_COOKIE, set1.value);
    expect((await probe()).status).toBe(401);
  });
  it("expires sessions after 30 days", async () => {
    vi.useFakeTimers();
    vi.stubEnv("JOURNAL_PASSWORD", "test-secret");
    await login("test-secret");
    const token = jar.lastSet!.value;
    jar.values.set(auth.AUTH_COOKIE, token);
    expect(auth.verifySession(token)).toBe(true);
    vi.setSystemTime(Date.now() + 31 * 24 * 3600 * 1000);
    expect(auth.verifySession(token)).toBe(false);
  });
  it("invalidates sessions when the password changes", async () => {
    vi.stubEnv("JOURNAL_PASSWORD", "test-secret");
    await login("test-secret");
    const token = jar.lastSet!.value;
    vi.stubEnv("JOURNAL_PASSWORD", "changed");
    expect(auth.verifySession(token)).toBe(false);
  });
  it("compares passwords without a length shortcut", () => {
    vi.stubEnv("JOURNAL_PASSWORD", "test-secret");
    expect(auth.verifyPassword("test-secret")).toBe(true);
    expect(auth.verifyPassword("test-secre")).toBe(false);
    expect(auth.verifyPassword("")).toBe(false);
    expect(auth.verifyPassword("x".repeat(10_000))).toBe(false);
  });
  it("throttles after five failures with 429 and recovers after 15 minutes (P33)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    vi.stubEnv("JOURNAL_PASSWORD", "test-secret");
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await login("wrong")).status);
    expect(codes).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    const blocked = await login("test-secret");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    vi.setSystemTime(new Date("2030-01-01T00:16:00Z"));
    expect((await login("test-secret")).status).toBe(200);
  });
  it("changes nothing without a password", async () => {
    vi.stubEnv("JOURNAL_PASSWORD", "");
    expect((await login("anything")).status).toBe(200);
    expect((await handler(() => ok({ data: true }))()).status).toBe(200);
  });
});

describe("sources of truth", () => {
  it("imports the broker SDK only from the adapter (ARC-07)", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync(
      `grep -rlE "from ['\\"]@luxalgo/broker-sdk" ${join(__dirname, "../src")} || true`,
    )
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean);
    expect(hits.map((h) => h.split("/src/")[1])).toEqual(["server/broker-adapter.ts"]);
  });
  it("never orders through the broker SDK", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync(
      `grep -rnE "from ['\\"]@luxalgo/broker-sdk/orders" ${join(__dirname, "../src")} || true`,
    ).toString();
    expect(hits.trim()).toBe("");
  });
  it("lets only the adapter's fetch reach the pinned IBKR Flex host", async () => {
    const { guardedBrokerFetch } = await import("../src/server/broker-adapter");
    const calls: { url: string; redirect?: string }[] = [];
    const inner = async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), redirect: init?.redirect });
      return new Response("ok");
    };
    const f = guardedBrokerFetch("ibkr-flex", inner as typeof fetch);
    await f("https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest");
    expect(calls[0]!.redirect).toBe("error");
    await expect(f("https://evil.example/x")).rejects.toThrow(/not allowed/i);
    await expect(f("http://ndcdyn.interactivebrokers.com/x")).rejects.toThrow(/not allowed/i);
  });
});

describe("external market fetch switch", () => {
  it("does not leave the machine when disabled and never follows redirects", async () => {
    const { setSetting } = await import("../src/server/settings");
    const seen: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push(init);
        return new Response("[]");
      }),
    );
    const { phaseFor } = await import("../src/server/market-phase");
    await phaseFor("BTCUSD", "2026-01-02T10:00:00Z").catch(() => null);
    const withDefault = seen.length;
    // default: allowed and redirect-hardened (fresh symbol so the memo does not hide the call)
    if (withDefault > 0) expect(seen[0]!.redirect).toBe("error");
    setSetting("disableExternalMarketFetch", "true");
    seen.length = 0;
    await phaseFor("ETHUSD", "2026-01-02T10:00:00Z").catch(() => null);
    expect(seen).toHaveLength(0);
    setSetting("disableExternalMarketFetch", "false");
    vi.unstubAllGlobals();
  });
});

describe("import limits", () => {
  beforeEach(() => vi.resetModules());
  it("rejects an import body above 9.5 MB with 413 and a missing content with 400", async () => {
    const { POST } = await import("../src/app/api/import/route");
    const big = json("/api/import", "POST", "{}", { "content-length": String(10 * 1024 * 1024) });
    expect((await POST(big)).status).toBe(413);
    expect((await POST(json("/api/import", "POST", { mode: "preview" }))).status).toBe(400);
  });
  it("rejects a file with more lines than the row limit", async () => {
    const { POST } = await import("../src/app/api/import/route");
    const content = "a,b\n" + "1,2\n".repeat(300_001);
    const res = await POST(json("/api/import", "POST", { mode: "preview", content }));
    expect(res.status).toBe(413);
  });
});
