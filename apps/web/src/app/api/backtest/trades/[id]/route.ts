import { eq } from "drizzle-orm";
import { backtestTrades, db } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, requireFound, type LooseBody } from "@/server/validation";
import { deleteTradeAttachments, text } from "@/server/backtest";

type Context = { params: Promise<{ id: string }> };

const findTrade = (id: string) => {
  const trade = db.select().from(backtestTrades).where(eq(backtestTrades.id, id)).get();
  requireFound(trade, "Backtest trade not found.");
  return trade;
};

/**
 * PATCH /api/backtest/trades/:id -> edit the review: setup, bias, notes, mistakes, learnings,
 * thoughts, state of mind and whether the plan was followed. `isReference` shares the trade as an
 * example on its playbook; the trade itself never leaves the backtest tables.
 */
export const PATCH = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const current = findTrade(id);
  const b = await readJsonBody<LooseBody>(request);
  const set: Partial<typeof backtestTrades.$inferInsert> = {};
  if (b.playbookId !== undefined) {
    requireValue(b.playbookId === null || text(b.playbookId, 64), "Invalid playbook.");
    set.playbookId = b.playbookId;
  }
  for (const key of ["bias", "notes", "mistakes", "learnings", "thoughts"] as const)
    if (b[key] !== undefined) {
      requireValue(text(b[key], 20_000), `${key} is too long.`);
      set[key] = b[key];
    }
  if (b.emotion !== undefined) {
    requireValue(b.emotion === null || text(b.emotion, 40), "Invalid emotion.");
    set.emotion = b.emotion || null;
  }
  if (b.followedPlan !== undefined) {
    requireValue(
      b.followedPlan === null || typeof b.followedPlan === "boolean",
      "Invalid followedPlan.",
    );
    set.followedPlan = b.followedPlan;
  }
  if (b.isReference !== undefined)
    requireValue(typeof b.isReference === "boolean", "Invalid isReference.");
  // a reference hangs off a playbook; without one the flag cannot stay set
  const playbookId = b.playbookId !== undefined ? b.playbookId : current.playbookId;
  requireValue(
    !(b.isReference === true && !playbookId),
    "Pick a playbook before sharing the trade as a reference.",
  );
  if (b.isReference !== undefined) set.isReference = b.isReference === true;
  if (!playbookId) set.isReference = false;
  if (Object.keys(set).length)
    db.update(backtestTrades).set(set).where(eq(backtestTrades.id, id)).run();
  return ok({ saved: true });
});

/** DELETE -> the trade and its screenshot. */
export const DELETE = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  findTrade(id);
  db.transaction(() => {
    deleteTradeAttachments([id]);
    db.delete(backtestTrades).where(eq(backtestTrades.id, id)).run();
  });
  return ok({ deleted: true });
});
