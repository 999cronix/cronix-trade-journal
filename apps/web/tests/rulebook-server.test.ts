import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-rulebook-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, accounts, tradePlans, trades } = await import("../src/db");
const { COLUMN_MIGRATIONS } = await import("../src/db");
const { setSetting } = await import("../src/server/settings");
const { rulebookStatus } = await import("../src/server/rulebook");
const rulebookRoute = await import("../src/app/api/rulebook/route");
const breakerRoute = await import("../src/app/api/circuit-breaker/route");
const { PATCH } = await import("../src/app/api/plans/[id]/route");
const { POST: execute } = await import("../src/app/api/plans/[id]/execute/route");
const { MIND_QUESTIONS } = await import("../src/lib/plan-mind");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const NOW = new Date().toISOString();
const json = (method: string, body: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const get = async () =>
  (await rulebookRoute.GET(new Request("http://localhost/api/rulebook"))).json();
const put = (body: unknown) =>
  rulebookRoute.PUT(new Request("http://localhost/api/rulebook", json("PUT", body)));

describe("schema", () => {
  it("adds trade_plans.risk_override lazily to older journals", () => {
    expect(COLUMN_MIGRATIONS).toContainEqual([
      "trade_plans",
      "risk_override",
      "TEXT NOT NULL DEFAULT ''",
    ]);
    const columns = db.$client.pragma("table_info(trade_plans)") as { name: string }[];
    expect(columns.map((c) => c.name)).toContain("risk_override");
  });
});

describe("/api/rulebook", () => {
  it("builds the first read from the old breaker limits and the defaults", async () => {
    setSetting("circuitBreaker", JSON.stringify({ streak: 4, maxTrades: 5, dailyLoss: 200 }));
    const { rulebook, status } = await get();
    expect(rulebook).toMatchObject({ maxRiskPct: 1, streak: 4, maxTrades: 5, dailyLoss: 200 });
    expect(status.equity).toBeNull();
    expect(status.window.active).toBe(false);
  });

  it("rejects invalid values with 400 and changes nothing", async () => {
    expect((await put({ maxRiskPct: 9 })).status).toBe(400);
    expect((await get()).rulebook.maxRiskPct).toBe(1);
  });

  it("needs a reason to raise the cap and logs the change", async () => {
    expect((await put({ maxRiskPct: 2 })).status).toBe(400);
    expect((await put({ maxRiskPct: 2, capReason: "   " })).status).toBe(400);
    const done = await put({ maxRiskPct: 2, capReason: "Six months of data" });
    expect(done.status).toBe(200);
    const { rulebook } = await get();
    expect(rulebook.maxRiskPct).toBe(2);
    expect(rulebook.riskCapHistory).toEqual([
      expect.objectContaining({ from: 1, to: 2, reason: "Six months of data" }),
    ]);
    // lowering needs no reason; the history cannot be written through the API
    expect((await put({ maxRiskPct: 1, riskCapHistory: [] })).status).toBe(200);
    const after = (await get()).rulebook;
    expect(after.maxRiskPct).toBe(1);
    expect(after.riskCapHistory).toHaveLength(2);
  });

  it("saves life fit, contingencies and the drawdown line", async () => {
    const res = await put({
      lifeFit: { screenHours: 2.5, allowedTfs: ["1m-15m", "1h-4h"], noTradeNote: "NY only" },
      maxDrawdownPct: 10,
      drawdownReaction: "stop and review",
    });
    expect(res.status).toBe(200);
    expect((await get()).rulebook.lifeFit.screenHours).toBe(2.5);
  });
});

describe("circuit breaker reads the rulebook", () => {
  it("returns the rulebook limits and writes edits back into it", async () => {
    const res = await breakerRoute.PUT(
      new Request(
        "http://localhost/api/circuit-breaker",
        json("PUT", { streak: 5, maxTrades: null, dailyLoss: 150 }),
      ),
    );
    expect(res.status).toBe(200);
    expect(await get()).toMatchObject({ rulebook: { streak: 5, maxTrades: null, dailyLoss: 150 } });
    const body = await (
      await breakerRoute.GET(new Request("http://localhost/api/circuit-breaker"))
    ).json();
    expect(body.limits).toMatchObject({ streak: 5, maxTrades: null, dailyLoss: 150 });
  });
});

describe("status: equity and drawdown", () => {
  it("is quiet without a start balance, then follows peak and current equity", async () => {
    db.insert(accounts)
      .values({
        id: "acc",
        name: "Main",
        kind: "manual",
        initialBalance: 20000,
        createdAt: NOW,
      })
      .run();
    const trade = (key: string, closedAt: string, netPnl: number) =>
      db
        .insert(trades)
        .values({
          key,
          accountId: "acc",
          symbol: "NQ",
          direction: "long",
          status: netPnl > 0 ? "win" : "loss",
          openedAt: closedAt,
          closedAt,
          quantity: 1,
          openQuantity: 0,
          avgEntry: 100,
          grossPnl: netPnl,
          fees: 0,
          netPnl,
          executionCount: 2,
          executionIdsJson: "[]",
          exitsJson: "[]",
        })
        .run();
    trade("t1", "2026-01-05T10:00:00.000Z", 1000);
    trade("t2", "2026-01-06T10:00:00.000Z", -2000);
    const status = rulebookStatus(null);
    expect(status.equity).toBe(19000);
    expect(status.drawdown.level).toBe("yellow");
    expect(status.drawdown.message).toBe(
      "95% of your drawdown line. Your reaction: stop and review.",
    );
    expect(status.raise.tradesSince).toBe(2);
    expect(status.raise.documented).toBe(0);
  });
});

describe("Execute and the risk cap (WB-01)", () => {
  const plan = (id: string) =>
    db
      .insert(tradePlans)
      .values({
        id,
        symbol: "NQ",
        direction: "long",
        accountId: "acc",
        plannedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
        riskAmount: 300,
      })
      .run();
  const patch = (id: string, body: unknown) =>
    PATCH(new Request(`http://localhost/api/plans/${id}`, json("PATCH", body)), {
      params: Promise.resolve({ id }),
    });
  const run = (id: string) =>
    execute(
      new Request(
        `http://localhost/api/plans/${id}/execute`,
        json("POST", {
          accountId: "acc",
          executions: [
            { symbol: "NQ", side: "buy", quantity: 1, price: 100, fee: 0, executedAt: NOW },
          ],
        }),
      ),
      { params: Promise.resolve({ id }) },
    );
  const answered = Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "checked"]));

  it("locks a plan above the cap (1.6% of 19 000 equity), an override reason lifts it", async () => {
    plan("over");
    await patch("over", { mind: answered });
    const locked = await run("over");
    expect(locked.status).toBe(400);
    expect((await locked.json()).error).toContain("is above your 1% cap");
    expect((await patch("over", { riskOverride: "Planned scale-in, reviewed" })).status).toBe(200);
    expect((await run("over")).status).toBe(200);
  });

  it("lets a 0.8% plan through, and warn mode never locks", async () => {
    plan("under");
    await patch("under", { mind: answered, riskAmount: 150 });
    expect((await run("under")).status).toBe(200);
    await put({ mode: "warn" });
    plan("warned");
    await patch("warned", { mind: answered });
    expect((await run("warned")).status).toBe(200);
  });
});
