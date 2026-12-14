import { eq } from "drizzle-orm";
import { db, tradePlans } from "@/db";
import { handler, ok, RequestError } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";
import { getMultipliers } from "@/server/settings";
import { transitionError } from "@/lib/plan-lists";
import {
  candidateTrades,
  deletePlanAttachments,
  findPlan,
  getPlanRules,
  linkedTrade,
  planValues,
  requireFinishable,
  toPlan,
} from "@/server/plans";

type Context = { params: Promise<{ id: string }> };

/** GET /api/plans/:id -> the plan, its linked trade, trades it could be linked to, the rules. */
export const GET = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const row = findPlan(id);
  return ok({
    plan: toPlan(row),
    trade: linkedTrade(row.tradeKey),
    candidates: candidateTrades(row),
    rules: getPlanRules(),
    multipliers: getMultipliers(),
  });
});

export const PATCH = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const row = findPlan(id);
  const body = await readJsonBody<LooseBody>(request);
  const set = planValues(body);
  if (body.status !== undefined) {
    const error = transitionError(set.status ?? row.status, set.outcomeReason ?? row.outcomeReason);
    if (error) throw new RequestError(error);
  }
  if (body.ready === true) requireFinishable(row, set);
  db.update(tradePlans)
    .set({ ...set, updatedAt: nowIso() })
    .where(eq(tradePlans.id, id))
    .run();
  return ok({ saved: true });
});

export const DELETE = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  findPlan(id);
  db.delete(tradePlans).where(eq(tradePlans.id, id)).run();
  deletePlanAttachments(id);
  return ok({ deleted: true });
});
