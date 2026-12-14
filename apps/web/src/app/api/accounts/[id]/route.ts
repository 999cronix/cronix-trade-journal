import { eq } from "drizzle-orm";
import { accounts, db, executions, trades } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { PROFIT_METHODS, finite, oneOf, readJsonBody, text } from "@/server/validation";
import { rebuildAccount } from "@/server/rebuild";
import { createVerifiedBackup } from "@/server/backup";
import { removeTradeDependents } from "@/server/executions";

type Params = { params: Promise<{ id: string }> };

export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const account = db.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!account) return bad("Account not found", 404);

  const raw = await readJsonBody(request);
  requireValue(raw.name === undefined || (text(raw.name, 200) && raw.name.trim()), "Invalid name.");
  requireValue(raw.broker === undefined || text(raw.broker, 100), "Invalid broker.");
  requireValue(raw.currency === undefined || text(raw.currency, 10), "Invalid currency.");
  requireValue(raw.initialBalance === undefined || finite(raw.initialBalance), "Invalid balance.");
  requireValue(
    raw.autoSync === undefined || typeof raw.autoSync === "boolean",
    "Invalid autoSync.",
  );
  requireValue(
    raw.profitCalcMethod === undefined || oneOf(raw.profitCalcMethod, PROFIT_METHODS),
    "profitCalcMethod must be fifo, lifo or wavg",
  );
  const body = raw as {
    name?: string;
    broker?: string;
    currency?: string;
    initialBalance?: number;
    profitCalcMethod?: (typeof PROFIT_METHODS)[number];
    autoSync?: boolean;
  };
  const patch: Partial<typeof accounts.$inferInsert> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.broker !== undefined) patch.broker = body.broker;
  if (body.currency !== undefined) patch.currency = body.currency;
  if (body.initialBalance !== undefined) patch.initialBalance = body.initialBalance;
  if (body.autoSync !== undefined) patch.autoSync = body.autoSync;
  if (body.profitCalcMethod !== undefined) patch.profitCalcMethod = body.profitCalcMethod;

  if (Object.keys(patch).length > 0) {
    db.update(accounts).set(patch).where(eq(accounts.id, id)).run();
  }
  // A new profit-calc method changes per-exit attribution — recompute.
  if (body.profitCalcMethod && body.profitCalcMethod !== account.profitCalcMethod) {
    rebuildAccount(id);
  }
  return ok({ updated: true });
});

export const DELETE = handler(async (_request: Request, { params }: Params) => {
  const { id } = await params;
  if (!db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, id)).get())
    return bad("Account not found", 404);
  // Irreversible: keep a copy of the whole journal first. If the copy fails, nothing is deleted.
  createVerifiedBackup("pre-delete");
  db.transaction((tx) => {
    removeTradeDependents(id);
    tx.delete(trades).where(eq(trades.accountId, id)).run();
    tx.delete(executions).where(eq(executions.accountId, id)).run();
    tx.delete(accounts).where(eq(accounts.id, id)).run();
  });
  return ok({ deleted: true });
});
