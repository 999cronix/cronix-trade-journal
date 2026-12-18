import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-bt-engine-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, backtestTrades, trades, backtestSessions, SCHEMA_VERSION } = await import("../src/db");
const sessions = await import("../src/app/api/backtest/sessions/route");
const one = await import("../src/app/api/backtest/sessions/[id]/route");
const sessionTrades = await import("../src/app/api/backtest/sessions/[id]/trades/route");

const req = (method: string, body: unknown) =>
  new Request("http://127.0.0.1:3100/api/x", {
    method,
    headers: { "content-type": "application/json", host: "127.0.0.1:3100" },
    body: JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const created = async () => {
  const res = await sessions.POST(req("POST", { contract: "MNQ", startAt: 1_700_000_000_000 }));
  return ((await res.json()) as { id: string }).id;
};
const closed = {
  direction: "LONG",
  orderType: "limit",
  contracts: 2,
  entry: 100,
  stop: 90,
  target: 120,
  exit: 110,
  entryAt: 1000,
  exitAt: 2000,
  exitReason: "target",
  mfePts: 12,
  maePts: 4,
  timeframe: "5m",
};

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

describe("engine columns and settings", () => {
  it("creates the journal at the current schema with the classic defaults", async () => {
    expect(db.$client.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    const id = await created();
    const row = db
      .select()
      .from(backtestSessions)
      .all()
      .find((s) => s.id === id)!;
    expect(row).toMatchObject({
      fillModel: "classic",
      feeBps: 4.5,
      makerFeeBps: 1.5,
      slippageTicks: 0,
    });
  });

  it("saves and validates fill model, fees and slippage", async () => {
    const id = await created();
    const ok = await one.PATCH(
      req("PATCH", { fillModel: "realistic", feeBps: 6, makerFeeBps: 2, slippageTicks: 1 }),
      ctx(id),
    );
    expect(ok.status).toBe(200);
    const row = db
      .select()
      .from(backtestSessions)
      .all()
      .find((s) => s.id === id)!;
    expect(row).toMatchObject({
      fillModel: "realistic",
      feeBps: 6,
      makerFeeBps: 2,
      slippageTicks: 1,
    });
    for (const bad of [
      { fillModel: "magic" },
      { feeBps: -1 },
      { feeBps: 5000 },
      { slippageTicks: "x" },
      { makerFeeBps: NaN },
    ]) {
      const res = await one.PATCH(req("PATCH", bad), ctx(id));
      expect(res.status).toBe(400);
    }
  });
});

describe("closing a trade", () => {
  it("keeps the classic cost model by default and stores the gross P&L", async () => {
    const id = await created();
    await sessionTrades.POST(req("POST", closed), ctx(id));
    const t = db
      .select()
      .from(backtestTrades)
      .all()
      .find((x) => x.sessionId === id)!;
    // MNQ: 10 pts x 2 contracts x $2 = 40 gross; costs = 2 x (1.5 + 0.25 x 2)
    expect(t.grossPnl).toBeCloseTo(40, 10);
    expect(t.commission).toBeCloseTo(4, 10);
    expect(t.pnl).toBeCloseTo(36, 10);
  });

  it("charges maker/taker bps in the realistic model: limit entry and target are both maker", async () => {
    const id = await created();
    await one.PATCH(req("PATCH", { fillModel: "realistic", feeBps: 10, makerFeeBps: 2 }), ctx(id));
    await sessionTrades.POST(req("POST", closed), ctx(id));
    const t = db
      .select()
      .from(backtestTrades)
      .all()
      .find((x) => x.sessionId === id)!;
    // notional per fill: price x $2 x 2 contracts; 2 bps of 400 + 2 bps of 440
    expect(t.grossPnl).toBeCloseTo(40, 10);
    expect(t.commission).toBeCloseTo(0.08 + 0.088, 10);
    expect(t.pnl).toBeCloseTo(40 - 0.168, 10);
    expect(t.r).toBeCloseTo(1, 10);
  });

  it("charges taker on a market entry and a stop exit", async () => {
    const id = await created();
    await one.PATCH(req("PATCH", { fillModel: "realistic", feeBps: 10, makerFeeBps: 2 }), ctx(id));
    await sessionTrades.POST(
      req("POST", { ...closed, orderType: "market", exit: 90, exitReason: "stop" }),
      ctx(id),
    );
    const t = db
      .select()
      .from(backtestTrades)
      .all()
      .find((x) => x.sessionId === id)!;
    expect(t.commission).toBeCloseTo(0.4 + 0.36, 10); // 10 bps of 400 and of 360
    expect(t.pnl).toBeCloseTo(-40 - 0.76, 10);
  });

  it("never writes backtest trades to the live trades table (BT-87)", async () => {
    const id = await created();
    await sessionTrades.POST(req("POST", closed), ctx(id));
    expect(db.select().from(trades).all()).toHaveLength(0);
  });
});
