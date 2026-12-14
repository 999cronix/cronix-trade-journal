import { eq } from "drizzle-orm";
import {
  db,
  trades,
  notes,
  missedTrades,
  propAccounts,
  propEntries,
  backtestTrades,
  tradePlans,
  assetOutlooks,
} from "@/db";
import { BACKTEST_ATTACHMENT } from "@/server/backtest";
import { PLAN_ATTACHMENT } from "@/server/plans";

/** Whether the record an attachment would hang on exists (shared by upload and move). */
export function attachmentOwnerExists(type: string, id: string) {
  if (type === "prop-account")
    return !!db
      .select({ id: propAccounts.id })
      .from(propAccounts)
      .where(eq(propAccounts.id, id))
      .get();
  if (type === "prop-entry")
    return !!db
      .select({ id: propEntries.id })
      .from(propEntries)
      .where(eq(propEntries.id, id))
      .get();
  if (type === "trade")
    return !!db.select({ key: trades.key }).from(trades).where(eq(trades.key, id)).get();
  if (type === "note")
    return !!db.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get();
  if (type === BACKTEST_ATTACHMENT)
    return !!db
      .select({ id: backtestTrades.id })
      .from(backtestTrades)
      .where(eq(backtestTrades.id, id))
      .get();
  if (type === PLAN_ATTACHMENT)
    return !!db.select({ id: tradePlans.id }).from(tradePlans).where(eq(tradePlans.id, id)).get();
  if (type === "outlook")
    return !!db
      .select({ id: assetOutlooks.id })
      .from(assetOutlooks)
      .where(eq(assetOutlooks.id, id))
      .get();
  if (type === "missed")
    return !!db
      .select({ id: missedTrades.id })
      .from(missedTrades)
      .where(eq(missedTrades.id, id))
      .get();
  return (
    type === "day" &&
    /^\d{4}-\d{2}-\d{2}$/.test(id) &&
    !isNaN(Date.parse(id)) &&
    new Date(id).toISOString().slice(0, 10) === id
  );
}
