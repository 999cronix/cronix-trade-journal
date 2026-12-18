import { and, asc, eq, inArray } from "drizzle-orm";
import { attachments, backtestSessions, backtestTrades, db } from "@/db";
import { requireValue } from "./api";
import { CONTRACTS, isContract } from "@/lib/backtest";
import { isFillModel } from "@/lib/backtest-engine";

export const BACKTEST_ATTACHMENT = "backtest-trade";

import { finite, requireFound, text } from "./validation";
export { finite, text };

export const findSession = (id: string) => {
  const session = db.select().from(backtestSessions).where(eq(backtestSessions.id, id)).get();
  requireFound(session, "Backtest session not found.");
  return session;
};

export const sessionTrades = (sessionId: string) =>
  db
    .select()
    .from(backtestTrades)
    .where(eq(backtestTrades.sessionId, sessionId))
    .orderBy(asc(backtestTrades.exitAt))
    .all();

/** Screenshots hang off backtest trades by id; attachments have no FK, so clear them by hand. */
export const deleteTradeAttachments = (tradeIds: string[]) => {
  if (!tradeIds.length) return;
  db.delete(attachments)
    .where(
      and(eq(attachments.ownerType, BACKTEST_ATTACHMENT), inArray(attachments.ownerId, tradeIds)),
    )
    .run();
};

/** Validates the account settings a session can be created or edited with. */
export function sessionSettings(b: Record<string, unknown>) {
  const set: Partial<typeof backtestSessions.$inferInsert> = {};
  if (b.contract !== undefined) {
    requireValue(isContract(b.contract), "Choose NQ, MNQ, ES, MES or XAU.");
    set.contract = b.contract;
    set.symbol = CONTRACTS[b.contract].symbol;
  }
  if (b.startBalance !== undefined) {
    requireValue(finite(b.startBalance) && b.startBalance > 0, "Capital must be above 0.");
    set.startBalance = b.startBalance;
  }
  if (b.leverage !== undefined) {
    requireValue(
      finite(b.leverage) && b.leverage > 0 && b.leverage <= 500,
      "Leverage must be 1–500.",
    );
    set.leverage = b.leverage;
  }
  if (b.riskPct !== undefined) {
    requireValue(finite(b.riskPct) && b.riskPct > 0 && b.riskPct <= 100, "Risk must be 0–100 %.");
    set.riskPct = b.riskPct;
  }
  if (b.fillModel !== undefined) {
    requireValue(isFillModel(b.fillModel), "Fill model must be classic or realistic.");
    set.fillModel = b.fillModel;
  }
  for (const [key, max, label] of [
    ["feeBps", 1000, "Taker fee"],
    ["makerFeeBps", 1000, "Maker fee"],
    ["slippageTicks", 1000, "Slippage"],
  ] as const) {
    if (b[key] === undefined) continue;
    const value = b[key];
    requireValue(finite(value) && value >= 0 && value <= max, `${label} must be 0–${max}.`);
    set[key] = value;
  }
  if (b.challenge !== undefined) {
    const c = b.challenge as Record<string, unknown> | null;
    const positive = (v: unknown) => finite(v) && v > 0 && v <= 1e9;
    requireValue(
      c === null ||
        (typeof c === "object" &&
          positive(c.target) &&
          positive(c.maxDrawdown) &&
          typeof c.trailing === "boolean" &&
          (c.dailyLoss === null || positive(c.dailyLoss))),
      "Challenge: target and max drawdown must be positive, daily loss positive or empty.",
    );
    set.challengeJson = c
      ? JSON.stringify({
          target: c.target,
          maxDrawdown: c.maxDrawdown,
          trailing: c.trailing,
          dailyLoss: c.dailyLoss,
        })
      : null;
  }
  return set;
}
