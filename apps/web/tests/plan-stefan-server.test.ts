import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-plan-stefan-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, tradePlans } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { planValues, toPlan } = await import("../src/server/plans");
const { PATCH } = await import("../src/app/api/plans/[id]/route");
const { POST } = await import("../src/app/api/plans/route");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const NOW = "2026-10-12T10:00:00.000Z";
const makePlan = (id: string, extra: Partial<typeof tradePlans.$inferInsert> = {}) =>
  db
    .insert(tradePlans)
    .values({
      id,
      symbol: "BTCUSDT",
      direction: "long",
      plannedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      ...extra,
    })
    .run();
const row = (id: string) => db.select().from(tradePlans).where(eq(tradePlans.id, id)).get()!;
const json = (body: unknown) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const patch = (id: string, body: unknown) =>
  PATCH(new Request(`http://localhost/api/plans/${id}`, { method: "PATCH", ...json(body) }), {
    params: Promise.resolve({ id }),
  });
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/plans", { method: "POST", ...json(body) }));

describe("new trade_plans columns (PKG-11)", () => {
  it("exist on a fresh journal with their defaults", () => {
    makePlan("fresh");
    const p = toPlan(row("fresh"));
    expect(p).toMatchObject({
      context: "",
      trigger: "",
      whatHappened: "",
      rangeHigh: null,
      rangeLow: null,
      rangeTf: "",
      levels: [],
      reactions: {},
      orderType: "",
      activation: "",
      alertsSet: false,
      cvdRead: "",
      confluenceItems: [],
    });
  });

  it("saves and loads every Stefan field", async () => {
    makePlan("full");
    const body = {
      context: "HTF range\nFunding flat",
      trigger: "5m reclaim of the Monday low",
      whatHappened: "Reclaimed, took TP1",
      rangeHigh: 70_000,
      rangeLow: 60_000,
      rangeTf: "1D",
      levels: [{ label: "PML", price: 61_400, note: "swept" }],
      reactions: { plus4r: "take 50%", stop_taken: "no revenge trade" },
      orderType: "oco",
      activation: "only after the SFP",
      alertsSet: true,
      cvdRead: "upside_failure",
      confluenceItems: [{ cat: "Fibs", note: ".618" }, "old text"],
    };
    expect((await patch("full", body)).status).toBe(200);
    const p = toPlan(row("full"));
    expect(p).toMatchObject({ ...body, confluences: ["Fibs: .618", "old text"] });
  });

  it("rejects bad values", () => {
    expect(() => planValues({ orderType: "iceberg" })).toThrow();
    expect(() => planValues({ cvdRead: "sideways" })).toThrow();
    expect(() => planValues({ reactions: { plus4r: "x".repeat(201) } })).toThrow();
    expect(() => planValues({ reactions: { unknown: "x" } })).toThrow();
    expect(() => planValues({ levels: [{ label: "x", price: "1" }] })).toThrow();
    expect(() => planValues({ alertsSet: "yes" })).toThrow();
    expect(() => planValues({ rangeHigh: "70000" })).toThrow();
  });

  it("normalizes the edges of a zone when saving", () => {
    const set = planValues({ levels: [{ label: "Pivot high", price: 103, priceTo: 100 }] });
    expect(JSON.parse(set.levelsJson as string)).toEqual([
      { label: "Pivot high", price: 100, priceTo: 103 },
    ]);
  });

  it("an old plan with text confluences opens as before", () => {
    makePlan("old", { confluencesJson: JSON.stringify(["PDH", "SMT"]) });
    const p = toPlan(row("old"));
    expect(p.confluences).toEqual(["PDH", "SMT"]);
    expect(p.confluenceItems).toEqual(["PDH", "SMT"]);
  });

  it("keeps the scenario reclaim gate and label", () => {
    const set = planValues({
      scenarios: [{ if: "a", then: "b", label: "PO3", reclaim_required: true }],
    });
    expect(JSON.parse(set.scenariosJson as string)).toEqual([
      { if: "a", then: "b", label: "PO3", reclaim_required: true },
    ]);
  });

  it("accepts the add_allowed step with its R", () => {
    const set = planValues({ steps: [{ when: "R >= 1.5", action: "add_allowed", r: 1.5 }] });
    expect(JSON.parse(set.stepsJson as string)[0]).toMatchObject({ r: 1.5 });
    expect(() => planValues({ steps: [{ when: "x", action: "add_allowed", r: -1 }] })).toThrow();
  });
});

describe("Finish plan needs the six fields (WB-07)", () => {
  const complete = {
    entry: 100,
    stop: 95,
    invalidation: "Daily close below 61,400.",
    thesis: "Sweep of the low into .618, long to the FVG.",
  };

  it("blocks without an invalidation and names the field", async () => {
    makePlan("fin-1", { entry: 100, stop: 95, thesis: "x" });
    const res = await patch("fin-1", { ready: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Invalidation");
    expect(row("fin-1").readyAt).toBeNull();
  });

  it("counts what is sent in the same request", async () => {
    makePlan("fin-2");
    expect((await patch("fin-2", { ...complete, ready: true })).status).toBe(200);
    expect(row("fin-2").readyAt).not.toBeNull();
  });

  it("a draft saves without the required fields", async () => {
    makePlan("draft");
    expect((await patch("draft", { thesis: "" })).status).toBe(200);
  });

  it("blocks a PO3 scenario without the reclaim gate", async () => {
    makePlan("fin-3");
    const res = await patch("fin-3", {
      ...complete,
      scenarios: [{ if: "a", then: "b", label: "Primary long (PO3)" }],
      ready: true,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("No reclaim, no trade");
  });
});

describe("batch creation", () => {
  it("creates ten plans in one call with the shared context", async () => {
    const symbols = "BTC ETH SOL XRP DOGE SUI HYPE TAO NEAR ONDO".split(" ");
    const res = await post({
      symbols,
      horizon: "weekly",
      direction: "short",
      context: "Risk-off week",
    });
    expect(res.status).toBe(200);
    const { ids } = (await res.json()) as { ids: string[] };
    expect(ids).toHaveLength(10);
    const plans = ids.map((id) => toPlan(row(id)));
    expect(plans.map((p) => p.symbol)).toEqual(symbols);
    expect(plans.every((p) => p.horizon === "weekly" && p.direction === "short")).toBe(true);
    expect(plans.every((p) => p.context === "Risk-off week")).toBe(true);
  });

  it("drops duplicates, rejects more than ten and an empty list", async () => {
    const res = await post({ symbols: ["btc", "BTC", " eth "] });
    expect(((await res.json()) as { ids: string[] }).ids).toHaveLength(2);
    const eleven = Array.from({ length: 11 }, (_, i) => `A${i}`);
    expect((await post({ symbols: eleven })).status).toBe(400);
    expect((await post({ symbols: [] })).status).toBe(400);
    expect((await post({ symbols: ["BTC", 5] })).status).toBe(400);
  });

  it("creates nothing when one plan is invalid", async () => {
    const before = (
      db.$client.prepare("SELECT COUNT(*) AS n FROM trade_plans").get() as { n: number }
    ).n;
    expect((await post({ symbols: ["BTC", "ETH"], horizon: "monthly" })).status).toBe(400);
    const after = (
      db.$client.prepare("SELECT COUNT(*) AS n FROM trade_plans").get() as { n: number }
    ).n;
    expect(after).toBe(before);
  });
});
