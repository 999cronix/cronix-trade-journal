import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-inline-review-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, accounts, trades } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { rebuildAccount } = await import("../src/server/rebuild");
const { PATCH } = await import("../src/app/api/trades/[key]/route");
const routine = await import("../src/app/api/journal/[date]/routine/route");
const breaker = await import("../src/app/api/circuit-breaker/route");

db.insert(accounts)
  .values({ id: "test", name: "Test", kind: "manual", createdAt: "2026-01-01" })
  .run();

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const addTrade = (key: string, netPnl: number) =>
  db
    .insert(trades)
    .values({
      key,
      accountId: "test",
      symbol: "NQ",
      direction: "long",
      status: netPnl > 0 ? "win" : "loss",
      openedAt: "2026-10-12T13:00:00.000Z",
      closedAt: "2026-10-12T13:10:00.000Z",
      quantity: 1,
      openQuantity: 0,
      avgEntry: 100,
      avgExit: 101,
      grossPnl: netPnl,
      fees: 0,
      netPnl,
      executionCount: 2,
      executionIdsJson: "[]",
      exitsJson: "[]",
    })
    .run();
const patch = (key: string, body: unknown) =>
  PATCH(
    new Request(`http://localhost/api/trades/${key}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ key }) },
  );
const row = (key: string) => db.select().from(trades).where(eq(trades.key, key)).get()!;

describe("inline review on a trade", () => {
  it("stores entry type, process note and the review stamp", async () => {
    addTrade("t1", 50);
    const res = await patch("t1", {
      entryType: "waited",
      planAdherenceScore: 4,
      inlineReviewed: true,
      followedPlan: true,
    });
    expect(res.status).toBe(200);
    const r = row("t1");
    expect(r.entryType).toBe("waited");
    expect(r.planAdherenceScore).toBe(4);
    expect(r.inlineReviewedAt).not.toBeNull();
    expect(r.processOutcomeQuadrant).toBe("followed_won");
  });
  it("rejects values outside the vocabulary", async () => {
    addTrade("t2", 50);
    expect((await patch("t2", { entryType: "greedy" })).status).toBe(400);
    expect((await patch("t2", { planAdherenceScore: 5 })).status).toBe(400);
  });
  it("sets the quadrant Broke · Won and keeps the main mistake", async () => {
    addTrade("t3", 400);
    await patch("t3", { followedPlan: false, mistakes: ["Entered early", "Chased"] });
    const r = row("t3");
    expect(r.processOutcomeQuadrant).toBe("broke_won");
    expect(r.errorCategory).toBe("Entered early");
    expect(JSON.parse(r.mistakesJson!)).toEqual(["Entered early", "Chased"]);
  });
  it("clears the mistakes when the plan was followed, even for a loss", async () => {
    addTrade("t4", -80);
    await patch("t4", { followedPlan: false, mistakes: ["Revenge"] });
    await patch("t4", { followedPlan: true });
    let r = row("t4");
    expect(JSON.parse(r.mistakesJson!)).toEqual([]);
    expect(r.errorCategory).toBeNull();
    expect(r.processOutcomeQuadrant).toBe("followed_lost");
    // a later attempt to tag a followed trade is dropped as well
    await patch("t4", { mistakes: ["Chased"] });
    r = row("t4");
    expect(JSON.parse(r.mistakesJson!)).toEqual([]);
  });
  it("survives a rebuild from executions like the other review fields", () => {
    // rebuild upserts only computed columns, so annotations stay; with no executions it deletes
    // vanished trades, so use a fresh key that has real executions
    db.$client
      .prepare(
        "INSERT INTO executions (id, account_id, symbol, side, quantity, price, fee, executed_at, source, content_hash, created_at) VALUES ('e1','test','NQ','buy',1,100,0,'2026-10-13T13:00:00.000Z','manual','h1','2026-10-13'),('e2','test','NQ','sell',1,102,0,'2026-10-13T13:05:00.000Z','manual','h2','2026-10-13')",
      )
      .run();
    rebuildAccount("test");
    const made = db
      .select()
      .from(trades)
      .all()
      .find((t) => t.openedAt.startsWith("2026-10-13"))!;
    db.update(trades)
      .set({ entryType: "forced", planAdherenceScore: 2, processOutcomeQuadrant: "broke_won" })
      .where(eq(trades.key, made.key))
      .run();
    rebuildAccount("test");
    const after = row(made.key);
    expect(after.entryType).toBe("forced");
    expect(after.planAdherenceScore).toBe(2);
    expect(after.processOutcomeQuadrant).toBe("broke_won");
  });
});

describe("session routine (WB-20..22)", () => {
  const put = (date: string, body: Record<string, unknown>) =>
    routine.PUT(
      new Request(`http://localhost/api/journal/${date}/routine`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ date }) },
    );
  const get = async (date: string) =>
    (
      await routine.GET(new Request("http://localhost/x"), { params: Promise.resolve({ date }) })
    ).json() as Promise<{
      data?: { routine: Record<string, unknown>; suggestion: unknown; today: string };
      routine?: Record<string, unknown>;
      suggestion?: unknown;
      today?: string;
    }>;
  const base = {
    bias: "",
    levels: "",
    maxTrades: null,
    phase: "",
    followed: null,
    emotion: "",
    tomorrow: "",
  };

  it("saves the new fields per date and reads them back", async () => {
    const res = await put("2026-01-12", {
      ...base,
      stateBefore: "yellow",
      stateReason: "Tired",
      clarity: "mixed",
      scenarios: "If BTC sweeps 64.2k and reclaims, long to 66k",
      maxRisk: 150,
      planBreak: "Took a second entry after the stop",
      notradeWaited: true,
      notradeNote: "closed the charts at 16:00",
      phase: "Transition",
    });
    expect(res.status).toBe(200);
    const body = await get("2026-01-12");
    const r = (body.data ?? body).routine as Record<string, unknown>;
    expect(r).toMatchObject({
      stateBefore: "yellow",
      stateReason: "Tired",
      clarity: "mixed",
      maxRisk: 150,
      notradeWaited: true,
      phase: "Transition",
    });
    const other = (await get("2026-01-13")).routine ?? (await get("2026-01-13")).data!.routine;
    expect(other).toMatchObject({ stateBefore: "", clarity: "", maxRisk: null });
  });
  it("rejects bad values", async () => {
    expect((await put("2026-01-14", { ...base, stateBefore: "blue" })).status).toBe(400);
    expect((await put("2026-01-14", { ...base, clarity: "maybe" })).status).toBe(400);
    expect((await put("2026-01-14", { ...base, stateReason: "Sleepy" })).status).toBe(400);
    expect((await put("2026-01-14", { ...base, maxRisk: -5 })).status).toBe(400);
    expect((await put("2026-01-14", { ...base, planBreak: "x".repeat(301) })).status).toBe(400);
  });
  it("offers the latest earlier Tomorrow as the suggestion", async () => {
    await put("2026-02-02", { ...base, tomorrow: "Watch the weekly low" });
    const body = await get("2026-02-03");
    const s = (body.data ?? body).suggestion as { date: string; tomorrow: string };
    expect(s).toEqual({ date: "2026-02-02", tomorrow: "Watch the weekly low" });
  });
});

describe("circuit breaker with Max risk today (WB-21)", () => {
  it("uses the day's max risk instead of the rulebook daily loss", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const res = await routine.PUT(
      new Request(`http://localhost/x`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bias: "",
          levels: "",
          maxTrades: null,
          phase: "",
          followed: null,
          emotion: "",
          tomorrow: "",
          maxRisk: 150,
        }),
      }),
      { params: Promise.resolve({ date: day }) },
    );
    expect(res.status).toBe(200);
    const body = (await (await breaker.GET(new Request("http://localhost/x"))).json()) as {
      data?: { dailyLossToday: number | null };
      dailyLossToday?: number | null;
    };
    expect((body.data ?? body).dailyLossToday).toBe(150);
  });
});
