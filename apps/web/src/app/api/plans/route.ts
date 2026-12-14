import { and, desc, eq, inArray, like } from "drizzle-orm";
import { attachments, db, tradePlans, trades } from "@/db";
import { handler, ok } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";
import { getDefaultAccountId, getMultipliers } from "@/server/settings";
import { batchSymbols, getPlanRules, PLAN_ATTACHMENT, planValues, toPlan } from "@/server/plans";

/** GET /api/plans -> every plan (with its first screenshot and linked P&L) plus the rules. */
export const GET = handler(() => {
  const rows = db.select().from(tradePlans).orderBy(desc(tradePlans.plannedAt)).all();
  const covers = new Map<string, string>();
  for (const a of db
    .select({ id: attachments.id, ownerId: attachments.ownerId })
    .from(attachments)
    .where(and(eq(attachments.ownerType, PLAN_ATTACHMENT), like(attachments.mime, "image/%")))
    .all())
    if (!covers.has(a.ownerId)) covers.set(a.ownerId, a.id);
  const keys = rows.map((r) => r.tradeKey).filter((k): k is string => !!k);
  const pnl = new Map(
    keys.length
      ? db
          .select({ key: trades.key, netPnl: trades.netPnl })
          .from(trades)
          .where(inArray(trades.key, keys))
          .all()
          .map((t) => [t.key, t.netPnl])
      : [],
  );
  return ok({
    plans: rows.map((row) => ({
      ...toPlan(row),
      cover: covers.get(row.id) ?? null,
      tradePnl: row.tradeKey ? (pnl.get(row.tradeKey) ?? null) : null,
    })),
    rules: getPlanRules(),
    multipliers: getMultipliers(),
  });
});

/**
 * POST -> a new plan for now, on the default account and the last planned symbol. With
 * `symbols` (1 to 10) it creates one draft per symbol in a single transaction; every other field
 * of the body is shared by them.
 */
export const POST = handler(async (request: Request) => {
  const b = await readJsonBody(request, { optional: true });
  if (b && "symbols" in b) {
    const { symbols: list, ...shared } = b;
    const symbols = batchSymbols(list);
    const now = nowIso();
    const accountId = getDefaultAccountId();
    const ids = db.transaction(() =>
      symbols.map((symbol) => {
        const id = newId();
        db.insert(tradePlans)
          .values({
            id,
            symbol,
            direction: "long",
            accountId,
            plannedAt: now,
            createdAt: now,
            updatedAt: now,
            ...planValues({ ...shared, symbol }),
          })
          .run();
        return id;
      }),
    );
    return ok({ ids });
  }
  const last = db
    .select({ symbol: tradePlans.symbol })
    .from(tradePlans)
    .orderBy(desc(tradePlans.createdAt))
    .get();
  const id = newId();
  const now = nowIso();
  db.insert(tradePlans)
    .values({
      id,
      symbol: last?.symbol ?? "NQ",
      direction: "long",
      accountId: getDefaultAccountId(),
      plannedAt: now,
      createdAt: now,
      updatedAt: now,
      ...planValues(b),
    })
    .run();
  return ok({ id });
});
