import { eq } from "drizzle-orm";
import { backtestSessions, db } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";
import {
  deleteTradeAttachments,
  findSession,
  finite,
  sessionSettings,
  sessionTrades,
  text,
} from "@/server/backtest";
import { TF_MS } from "@/lib/trainer-bars";

type Context = { params: Promise<{ id: string }> };

/** GET /api/backtest/sessions/:id -> the session and its trades. */
export const GET = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  return ok({ session: findSession(id), trades: sessionTrades(id) });
});

/** PATCH -> rename, change contract/capital/leverage/risk, or save the replay head / timeframe. */
export const PATCH = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  findSession(id);
  const b = await readJsonBody<LooseBody>(request);
  const set: Partial<typeof backtestSessions.$inferInsert> = {};
  if (b.name !== undefined) {
    requireValue(text(b.name, 120) && b.name.trim(), "Give the session a name.");
    set.name = b.name.trim();
  }
  Object.assign(set, sessionSettings(b));
  if (b.cursorAt !== undefined) {
    requireValue(finite(b.cursorAt), "Invalid replay position.");
    set.cursorAt = b.cursorAt;
  }
  if (b.timeframe !== undefined) {
    requireValue(typeof b.timeframe === "string" && b.timeframe in TF_MS, "Invalid timeframe.");
    set.timeframe = b.timeframe;
  }
  if (b.notes !== undefined) {
    requireValue(text(b.notes, 20_000), "Notes are too long.");
    set.notes = b.notes;
  }
  db.update(backtestSessions)
    .set({ ...set, updatedAt: nowIso() })
    .where(eq(backtestSessions.id, id))
    .run();
  return ok({ saved: true });
});

/** DELETE -> the session, its trades (cascade) and their screenshots. */
export const DELETE = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  findSession(id);
  db.transaction(() => {
    deleteTradeAttachments(sessionTrades(id).map((trade) => trade.id));
    db.delete(backtestSessions).where(eq(backtestSessions.id, id)).run();
  });
  return ok({ deleted: true });
});
