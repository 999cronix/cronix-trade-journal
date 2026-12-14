import { and, eq, gte, lte } from "drizzle-orm";
import { db, tradePlans, trades } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";
import { insertExecutions, manualEntry, type ManualBody } from "@/server/executions";
import { findPlan, toPlan } from "@/server/plans";
import { mindGate } from "@/lib/plan-mind";
import { planRiskCheck } from "@/server/rulebook";

type Context = { params: Promise<{ id: string }> };

/**
 * POST -> record the fills of a planned trade as a real trade (same body as /api/executions),
 * link the trade to the plan and mark the plan executed, so it leaves the planned list.
 */
export const POST = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const plan = findPlan(id);
  requireValue(
    mindGate(toPlan(plan)).ok,
    "Answer the mind questions (or give a skip reason) before executing.",
  );
  // WB-01: a plan above the risk cap stays locked until the size drops or an override reason exists
  const risk = planRiskCheck(plan);
  requireValue(!risk.blocked, `${risk.message}. Lower the size or write an override reason.`);
  const { accountId, rows, notes } = manualEntry(
    (await readJsonBody<LooseBody>(request)) as ManualBody,
  );
  const result = insertExecutions(accountId, rows, "manual", notes);

  // the trade opens with the earliest fill; find it to link the plan
  const first = rows.reduce((a, b) =>
    Date.parse(b.executedAt) < Date.parse(a.executedAt) ? b : a,
  );
  const at = Date.parse(first.executedAt);
  const trade = db
    .select({ key: trades.key })
    .from(trades)
    .where(
      and(
        eq(trades.accountId, accountId),
        eq(trades.symbol, first.symbol),
        gte(trades.openedAt, new Date(at - 1000).toISOString()),
        lte(trades.openedAt, new Date(at + 1000).toISOString()),
      ),
    )
    .get();
  db.update(tradePlans)
    .set({ status: "executed", accountId, tradeKey: trade?.key ?? null, updatedAt: nowIso() })
    .where(eq(tradePlans.id, id))
    .run();
  return ok({ ...result, tradeKey: trade?.key ?? null });
});
