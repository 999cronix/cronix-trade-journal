import { eq } from "drizzle-orm";
import { backtestSessions, backtestTrades, db } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";
import { findSession, finite, text } from "@/server/backtest";
import { CONTRACTS, costPerUnit, isContract, isStep, tradePnl } from "@/lib/backtest";
import { settleTrade, type Liquidity } from "@/lib/backtest-engine";
import { TF_MS } from "@/lib/trainer-bars";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/backtest/sessions/:id/trades -> record a closed backtest trade.
 * P&L and R are computed here from the fills, the session's current contract and its fees.
 */
export const POST = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const session = findSession(id);
  requireValue(isContract(session.contract), "This session has an unknown contract.");
  const b = await readJsonBody<LooseBody>(request);
  requireValue(
    b.direction === "LONG" || b.direction === "SHORT",
    "Direction must be LONG or SHORT.",
  );
  requireValue(["market", "limit", "stop"].includes(b.orderType), "Invalid order type.");
  requireValue(["stop", "target", "manual"].includes(b.exitReason), "Invalid exit reason.");
  const spec = CONTRACTS[session.contract];
  requireValue(
    typeof b.contracts === "number" && isStep(b.contracts, spec.step),
    spec.step === 1
      ? "Contracts must be a whole number."
      : `Size must be in steps of ${spec.step}.`,
  );
  for (const key of ["entry", "stop", "exit", "entryAt", "exitAt", "mfePts", "maePts"])
    requireValue(finite(b[key]), `Invalid ${key}.`);
  requireValue(b.mfePts >= 0 && b.maePts >= 0, "MAE/MFE can't be negative.");
  requireValue(b.target === null || finite(b.target), "Invalid target.");
  requireValue(
    b.exits === undefined ||
      (Array.isArray(b.exits) &&
        b.exits.length <= 4 &&
        b.exits.every(
          (x: { price: unknown; qty: unknown; at: unknown; reason: unknown } | null) =>
            !!x &&
            typeof x === "object" &&
            finite(x.price) &&
            (x.price as number) > 0 &&
            finite(x.qty) &&
            (x.qty as number) > 0 &&
            finite(x.at) &&
            text(x.reason, 20),
        ) &&
        Math.abs(b.exits.reduce((a: number, x: { qty: number }) => a + x.qty, 0) - b.contracts) <
          1e-6),
    "Invalid partial exits.",
  );
  requireValue(b.exitAt >= b.entryAt, "The exit can't be before the entry.");
  requireValue(typeof b.timeframe === "string" && b.timeframe in TF_MS, "Invalid timeframe.");
  requireValue(b.playbookId == null || text(b.playbookId, 64), "Invalid playbook.");
  for (const key of ["bias", "notes", "mistakes", "learnings"])
    requireValue(b[key] === undefined || text(b[key], 20_000), `${key} is too long.`);

  // With partial exits the stored exit is their size-weighted average, whatever the client sent.
  if (b.exits)
    b.exit =
      b.exits.reduce((a: number, x: { price: number; qty: number }) => a + x.price * x.qty, 0) /
      b.contracts;
  const risk = Math.abs(b.entry - b.stop);
  const points = b.direction === "LONG" ? b.exit - b.entry : b.entry - b.exit;
  const tradeId = newId();
  let pnl: { gross: number; commission: number; net: number };
  let r = risk ? points / risk : 0;
  if (session.fillModel === "realistic") {
    // bps fees: a limit entry and take-profits are maker fills, everything else is taker
    const maker = (reason: string) => reason === "target" || /^tp\d/.test(reason);
    const liquidity = (reason: string): Liquidity => (maker(reason) ? "maker" : "taker");
    const settled = settleTrade(
      {
        dir: b.direction,
        entry: b.entry,
        initialStop: b.stop,
        contracts: b.contracts,
        entryLiquidity: b.orderType === "limit" ? "maker" : "taker",
        exits: (
          b.exits ?? [{ price: b.exit, qty: b.contracts, at: b.exitAt, reason: b.exitReason }]
        ).map((x: { price: number; qty: number; at: number; reason: string }) => ({
          price: x.price,
          qty: x.qty,
          at: x.at,
          reason: x.reason,
          liquidity: liquidity(x.reason),
        })),
      },
      {
        tick: spec.tick,
        pointValue: spec.pointValue,
        takerFeeBps: session.feeBps,
        makerFeeBps: session.makerFeeBps,
        slippageTicks: session.slippageTicks,
      },
    );
    pnl = { gross: settled.grossPnl, commission: settled.fees, net: settled.netPnl };
    r = settled.r;
  } else {
    pnl = tradePnl(b.direction, b.entry, b.exit, b.contracts, spec.pointValue, costPerUnit(spec));
  }
  db.transaction(() => {
    db.insert(backtestTrades)
      .values({
        id: tradeId,
        sessionId: id,
        contract: session.contract,
        direction: b.direction,
        orderType: b.orderType,
        contracts: b.contracts,
        entry: b.entry,
        stop: b.stop,
        target: b.target,
        exit: b.exit,
        entryAt: b.entryAt,
        exitAt: b.exitAt,
        exitReason: b.exitReason,
        pnl: pnl.net,
        grossPnl: pnl.gross,
        commission: pnl.commission,
        r,
        mfeR: risk ? b.mfePts / risk : 0,
        maeR: risk ? b.maePts / risk : 0,
        timeframe: b.timeframe,
        playbookId: b.playbookId ?? null,
        bias: b.bias ?? "",
        notes: b.notes ?? "",
        mistakes: b.mistakes ?? "",
        learnings: b.learnings ?? "",
        exitsJson: b.exits ? JSON.stringify(b.exits) : null,
        createdAt: nowIso(),
      })
      .run();
    db.update(backtestSessions)
      .set({ updatedAt: nowIso() })
      .where(eq(backtestSessions.id, id))
      .run();
  });
  return ok({ id: tradeId, pnl: pnl.net, r });
});
