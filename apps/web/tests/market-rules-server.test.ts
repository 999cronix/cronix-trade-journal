import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-market-rules-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db } = await import("../src/db");
const { assetOutlooks } = await import("../src/db/schema");
const { getOrCreateOutlook } = await import("../src/server/outlook");
const { GET: getOutlook, PUT: putOutlook } = await import("../src/app/api/outlooks/route");
const { GET: getRules, PUT: putRule } = await import("../src/app/api/market-rules/route");
const { POST: postObs } = await import("../src/app/api/market-rules/obs/route");
const { GET: getWeek, PUT: putWeek } = await import("../src/app/api/week-plans/route");
const { currentStates } = await import("../src/server/market-rules");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const call = (url: string, method: string, body?: unknown) =>
  new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const rules = async () =>
  (await (await getRules()).json()) as {
    rules: { id: string; status: string; seen: number; worked: number; decidedAt: string | null }[];
    states: Record<string, string>;
    wyckoff: Record<string, { phase: string; backInside: boolean }>;
    validUntil: Record<string, string>;
    drafts: number;
  };

describe("rule status", () => {
  it("starts every rule as a draft", async () => {
    const r = await rules();
    expect(r.rules).toHaveLength(17);
    expect(r.rules.every((x) => x.status === "draft" && x.decidedAt === null)).toBe(true);
    expect(r.drafts).toBe(17);
  });

  it("approves a rule with a dated note, and rejects unknown ids and statuses", async () => {
    const ok = await putRule(
      call("http://x/api/market-rules", "PUT", { ruleId: "MR-01", status: "approved", note: "ok" }),
    );
    expect(ok.status).toBe(200);
    const r = await rules();
    const row = r.rules.find((x) => x.id === "MR-01");
    expect(row?.status).toBe("approved");
    expect(row?.decidedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(r.drafts).toBe(16);
    for (const body of [
      { ruleId: "MR-99", status: "approved" },
      { ruleId: "MR-01", status: "maybe" },
      { ruleId: "MR-16", status: "approved" },
    ])
      expect((await putRule(call("http://x/api/market-rules", "PUT", body))).status).toBe(400);
  });
});

describe("observations", () => {
  const obs = (body: unknown) => postObs(call("http://x/api/market-rules/obs", "POST", body));
  it("counts one observation per rule, day and symbol, and 'worked' upgrades it", async () => {
    expect((await obs({ ruleId: "MR-02", symbol: "BTCUSDT", kind: "seen" })).status).toBe(200);
    await obs({ ruleId: "MR-02", symbol: "btcusdt", kind: "seen" });
    let row = (await rules()).rules.find((x) => x.id === "MR-02");
    expect([row?.seen, row?.worked]).toEqual([1, 0]);
    await obs({ ruleId: "MR-02", symbol: "BTCUSDT", kind: "worked" });
    await obs({ ruleId: "MR-02", symbol: "ETHUSDT", kind: "worked" });
    row = (await rules()).rules.find((x) => x.id === "MR-02");
    expect([row?.seen, row?.worked]).toEqual([2, 2]);
  });
  it("rejects an unknown rule or kind", async () => {
    expect((await obs({ ruleId: "MR-00", symbol: "BTC", kind: "seen" })).status).toBe(400);
    expect((await obs({ ruleId: "MR-02", symbol: "BTC", kind: "nope" })).status).toBe(400);
  });
});

describe("outlook structure (WB-25)", () => {
  const put = (body: unknown) => putOutlook(call("http://x/api/outlooks", "PUT", body));
  const read = async (asset: string, period = "2026-10-12") =>
    (
      await (
        await getOutlook(
          new Request(`http://x/api/outlooks?asset=${asset}&horizon=daily&period=${period}`),
        )
      ).json()
    ).outlook;

  it("a new outlook has empty structure (the page shows placeholders)", async () => {
    expect(await read("BTC")).toMatchObject({
      bigHigh: null,
      innerLow: null,
      read: [],
      invalidation: [],
      validUntil: "",
      entryZone: "",
      state: "",
      keyLevel: null,
    });
  });

  it("saves the four range values, the lists and the texts", async () => {
    const { id } = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    const res = await put({
      id,
      bigHigh: 90,
      bigLow: 40,
      innerHigh: 75,
      innerLow: 55,
      read: ["lower highs since Mar", "  ", "supply above"],
      validUntil: "close above the swing high",
      invalidation: ["MSS: displace pivot X with a body close", "then retest"],
      entryZone: "below the inner low",
      keyLevel: 61,
    });
    expect(res.status).toBe(200);
    expect(await read("BTC")).toMatchObject({
      bigHigh: 90,
      bigLow: 40,
      innerHigh: 75,
      innerLow: 55,
      read: ["lower highs since Mar", "supply above"],
      validUntil: "close above the swing high",
      invalidation: ["MSS: displace pivot X with a body close", "then retest"],
      entryZone: "below the inner low",
      keyLevel: 61,
    });
  });

  it("rejects non-numbers and lists that are too long", async () => {
    const { id } = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    expect((await put({ id, bigHigh: "high" })).status).toBe(400);
    expect((await put({ id, read: Array(30).fill("x") })).status).toBe(400);
    expect((await put({ id, read: [1] })).status).toBe(400);
  });

  it("takes a state only from the list of its own asset", async () => {
    const { id } = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    expect((await put({ id, state: "no_local_structure_yet" })).status).toBe(200);
    expect((await put({ id, state: "at_support" })).status).toBe(400);
    expect((await read("BTC")).state).toBe("no_local_structure_yet");
    const eth = getOrCreateOutlook("ETH", "daily", "2026-10-12");
    expect((await put({ id: eth.id, state: "unclear" })).status).toBe(400);
  });

  it("keeps pair states under PAIR: keys, weekly only", async () => {
    const pair = getOrCreateOutlook("PAIR:ETHBTC", "weekly", "2026-W42");
    expect((await put({ id: pair.id, state: "broke_up_retest_holds" })).status).toBe(200);
    expect(() => getOrCreateOutlook("PAIR:ETHBTC", "daily", "2026-10-12")).toThrow();
    expect(() => getOrCreateOutlook("PAIR:NOPE", "weekly", "2026-W42")).toThrow();
  });

  it("saves the Wyckoff phase and the re-entry flag", async () => {
    const { id } = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    expect((await put({ id, wyckoffPhase: "markdown", backInsideRange: true })).status).toBe(200);
    expect((await put({ id, wyckoffPhase: "sideways" })).status).toBe(400);
    expect(await read("BTC")).toMatchObject({ wyckoffPhase: "markdown", backInsideRange: true });
  });
});

describe("current states", () => {
  it("returns the newest set state and ignores one older than two weeks", async () => {
    const r = await rules();
    expect(r.states["PAIR:ETHBTC"]).toBe("broke_up_retest_holds");
    expect(r.states.BTC).toBe("no_local_structure_yet");
    expect(r.wyckoff.BTC).toEqual({ phase: "markdown", backInside: true });
    expect(r.validUntil.BTC).toBe("close above the swing high");
    const later = currentStates(Date.now() + 15 * 86_400_000);
    expect(later.states).toEqual({});
    expect(later.wyckoff).toEqual({});
    expect(later.validUntil).toEqual({});
    void assetOutlooks;
  });
});

describe("week plan (WB-24)", () => {
  const week = (body: unknown) => putWeek(call("http://x/api/week-plans", "PUT", body));
  const read = async (weekStart: string) =>
    (await (
      await getWeek(new Request(`http://x/api/week-plans?weekStart=${weekStart}`))
    ).json()) as {
      plan: { types: string[]; riskPct: number | null; maxTrades: number | null; note: string };
      suggested: string[];
    };

  it("is normal by default and suggests month-end for the last trading week", async () => {
    expect((await read("2026-10-12")).plan).toMatchObject({ types: ["normal"], riskPct: null });
    expect((await read("2026-10-26")).suggested).toEqual(["month_end"]);
  });

  it("saves NFP with 0.5 % and 3 trades, and switching to normal removes the types", async () => {
    expect(
      (await week({ weekStart: "2026-10-12", types: ["nfp"], riskPct: 0.5, maxTrades: 3 })).status,
    ).toBe(200);
    expect((await read("2026-10-12")).plan).toMatchObject({
      types: ["nfp"],
      riskPct: 0.5,
      maxTrades: 3,
    });
    await week({ weekStart: "2026-10-12", types: ["normal"], riskPct: null, maxTrades: null });
    expect((await read("2026-10-12")).plan).toMatchObject({
      types: ["normal"],
      riskPct: null,
      maxTrades: null,
    });
  });

  it("allows several types, and keeps what a partial save leaves out", async () => {
    await week({ weekStart: "2026-10-19", types: ["fomc", "summer_chop"], note: "thin" });
    await week({ weekStart: "2026-10-19", riskPct: 0.25 });
    expect((await read("2026-10-19")).plan).toMatchObject({
      types: ["fomc", "summer_chop"],
      riskPct: 0.25,
      note: "thin",
    });
  });

  it("rejects a day that is no Monday, an unknown type and bad numbers", async () => {
    for (const body of [
      { weekStart: "2026-10-13", types: ["nfp"] },
      { weekStart: "2026-10-12", types: ["gap"] },
      { weekStart: "2026-10-12", riskPct: 0 },
      { weekStart: "2026-10-12", riskPct: 250 },
      { weekStart: "2026-10-12", maxTrades: 2.5 },
      { weekStart: "2026-10-12", maxTrades: 0 },
    ])
      expect((await week(body)).status).toBe(400);
  });
});
