import { desc, sql } from "drizzle-orm";
import { backtestSessions, backtestTrades, db } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";
import { finite, sessionSettings, text } from "@/server/backtest";
import { CONTRACTS, isContract } from "@/lib/backtest";
import { TF_MS } from "@/lib/trainer-bars";
import { SCENARIOS } from "@/lib/backtest-practice";

/**
 * GET /api/backtest/sessions -> every session with its trade count and net P&L, plus the
 * market and entry time of every backtest trade (the start screen greys out those days).
 */
export const GET = handler(() => {
  const totals = db
    .select({
      sessionId: backtestTrades.sessionId,
      trades: sql<number>`count(*)`,
      netPnl: sql<number>`coalesce(sum(${backtestTrades.pnl}), 0)`,
    })
    .from(backtestTrades)
    .groupBy(backtestTrades.sessionId)
    .all();
  const bySession = new Map(totals.map((row) => [row.sessionId, row]));
  return ok({
    sessions: db
      .select()
      .from(backtestSessions)
      .orderBy(desc(backtestSessions.updatedAt))
      .all()
      .map((session) => ({
        ...session,
        trades: bySession.get(session.id)?.trades ?? 0,
        netPnl: bySession.get(session.id)?.netPnl ?? 0,
      })),
    traded: db
      .select({ contract: backtestTrades.contract, entryAt: backtestTrades.entryAt })
      .from(backtestTrades)
      .all()
      .map((t) => ({
        symbol: isContract(t.contract) ? CONTRACTS[t.contract].symbol : t.contract,
        entryAt: t.entryAt,
      })),
  });
});

/** POST /api/backtest/sessions -> start a session (capital, leverage and risk are edited later). */
export const POST = handler(async (request: Request) => {
  const b = await readJsonBody<LooseBody>(request);
  requireValue(isContract(b.contract), "Choose NQ, MNQ, ES, MES or XAU.");
  requireValue(finite(b.startAt), "Choose a start date.");
  requireValue(b.name === undefined || (text(b.name, 120) && b.name.trim()), "Invalid name.");
  requireValue(b.timeframe === undefined || b.timeframe in TF_MS, "Choose a valid timeframe.");
  requireValue(
    b.scenario === undefined ||
      b.scenario === "" ||
      SCENARIOS.some((scenario) => scenario.id === b.scenario),
    "Unknown scenario.",
  );
  requireValue(b.notes === undefined || text(b.notes, 20_000), "Notes are too long.");
  const settings = sessionSettings(b);
  const id = newId();
  const now = nowIso();
  db.insert(backtestSessions)
    .values({
      id,
      name: b.name?.trim() || `${b.contract} · ${new Date(b.startAt).toISOString().slice(0, 10)}`,
      symbol: CONTRACTS[b.contract as keyof typeof CONTRACTS].symbol,
      contract: b.contract,
      startBalance: 10_000,
      leverage: 20,
      riskPct: 1,
      ...settings,
      startAt: b.startAt,
      cursorAt: b.startAt,
      timeframe: b.timeframe ?? "5m",
      scenario: b.scenario ?? "",
      notes: b.notes ?? "",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return ok({ id });
});
