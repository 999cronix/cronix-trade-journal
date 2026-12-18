import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-bt-bridge-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, trades, backtestTrades, SCHEMA_VERSION } = await import("../src/db");
const sessions = await import("../src/app/api/backtest/sessions/route");
const sessionTrades = await import("../src/app/api/backtest/sessions/[id]/trades/route");
const tradeRoute = await import("../src/app/api/backtest/trades/[id]/route");
const playbookRoute = await import("../src/app/api/playbooks/route");

const req = (method: string, body: unknown) =>
  new Request("http://127.0.0.1:3119/api/x", {
    method,
    headers: { "content-type": "application/json", host: "127.0.0.1:3119" },
    body: JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const closed = {
  direction: "LONG",
  orderType: "limit",
  contracts: 1,
  entry: 100,
  stop: 90,
  target: 120,
  exit: 120,
  entryAt: 1000,
  exitAt: 2000,
  exitReason: "target",
  mfePts: 20,
  maePts: 2,
  timeframe: "5m",
};
const json = async (res: Response) => (await res.json()) as Record<string, any>;

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

describe("playbook bridge", () => {
  it("marks a practice trade as playbook reference and shows backtest expectancy next to live", async () => {
    expect(db.$client.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    const { id: sessionId } = await json(
      await sessions.POST(req("POST", { contract: "MNQ", startAt: 1_700_000_000_000 })),
    );
    const { id: playbookId } = await json(await playbookRoute.POST(req("POST", { name: "ORB" })));
    const saved = await json(await sessionTrades.POST(req("POST", closed), ctx(sessionId)));
    const tradeId = saved.id as string;

    // a reference needs a playbook to hang off
    const bad = await tradeRoute.PATCH(req("PATCH", { isReference: true }), ctx(tradeId));
    expect(bad.status).toBe(400);

    const ok = await tradeRoute.PATCH(
      req("PATCH", { playbookId, isReference: true }),
      ctx(tradeId),
    );
    expect(ok.status).toBe(200);

    const { playbooks } = await json(await playbookRoute.GET());
    const pb = playbooks.find((p: { id: string }) => p.id === playbookId);
    expect(pb.references).toHaveLength(1);
    expect(pb.references[0]).toMatchObject({ id: tradeId, direction: "LONG", r: 2 });
    expect(pb.expectancy.backtest).toMatchObject({ trades: 1, avgR: 2 });
    expect(pb.expectancy.live.trades).toBe(0);
    expect(pb.expectancy.verdict.kind).toBe("too-few");

    // BT-87: the live table never receives the practice trade
    expect(db.select().from(trades).all()).toHaveLength(0);
    expect(db.select().from(backtestTrades).all()).toHaveLength(1);
  });

  it("drops the reference flag when the trade loses its playbook", async () => {
    const row = db.select().from(backtestTrades).all()[0]!;
    await tradeRoute.PATCH(req("PATCH", { playbookId: null }), ctx(row.id));
    const after = db.select().from(backtestTrades).all()[0]!;
    expect(after.isReference).toBe(false);
  });
});
