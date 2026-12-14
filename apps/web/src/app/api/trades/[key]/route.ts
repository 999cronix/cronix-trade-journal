import { tradeRisk, tradeR, plannedR } from "@cronix/journal-core";
import { eq } from "drizzle-orm";
import { db, trades, playbooks, accounts } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { deleteExecutionsForTrades, listExecutions } from "@/server/executions";
import { nowIso } from "@/server/ids";
import { getTradeByKey, rowToTrade } from "@/server/trades-query";
import { getTimeZone } from "@/server/settings";
import { uploadsOf } from "@/server/uploads";
import { phaseFor, phaseText } from "@/server/market-phase";
import { storedWeeks, tradeWeek } from "@/server/news-weeks";
import { MARKET_PHASES } from "@/lib/trade-plan";
import { ENTRY_TYPES, mistakesFor, quadrantOf } from "@/lib/inline-review";

type Params = { params: Promise<{ key: string }> };

export const GET = handler(async (_request: Request, { params }: Params) => {
  const { key } = await params;
  const row = getTradeByKey(key);
  if (!row) return bad("Trade not found", 404);
  const trade = rowToTrade(row);
  const fills = listExecutions(row.accountId, trade.executionIds);
  const week = storedWeeks().get(tradeWeek(row.openedAt));
  return ok({
    // the market around the trade: computed phase and, when the journal saw it, the week type
    context: {
      phase: phaseText(await phaseFor(row.symbol, row.openedAt)),
      weekTypes: week?.types ?? null,
    },
    timeZone: getTimeZone(),
    trade: {
      ...row,
      status: trade.status,
      riskAmount: tradeRisk(trade),
      realizedR: tradeR(trade),
      plannedR: plannedR(trade),
      contractMultiplier: trade.contractMultiplier ?? null,
      currency:
        db
          .select({ currency: accounts.currency })
          .from(accounts)
          .where(eq(accounts.id, row.accountId))
          .get()?.currency ?? "USD",
    },
    executions: fills,
    // load tags: the CSV uploads this trade's fills came from
    uploads: uploadsOf(fills.map((fill) => fill.uploadId)),
  });
});

interface AnnotateBody {
  notes?: string | null;
  tags?: string[];
  mistakes?: string[];
  playbookId?: string | null;
  rating?: number | null;
  stopLoss?: number | null;
  profitTarget?: number | null;
  reviewed?: boolean;
  followedPlan?: boolean | null;
  emotion?: string | null;
  marketPhase?: string | null;
  entryType?: string | null;
  /** 1..4, the process note of the inline review */
  planAdherenceScore?: number | null;
  /** true stamps the inline review time, false clears it */
  inlineReviewed?: boolean;
}

export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { key } = await params;
  const decoded = key;
  const row = getTradeByKey(decoded);
  if (!row) return bad("Trade not found", 404);

  const body = (await readJsonBody<LooseBody>(request)) as AnnotateBody;
  for (const field of ["stopLoss", "profitTarget", "rating"] as const)
    requireValue(
      body[field] == null || (typeof body[field] === "number" && Number.isFinite(body[field])),
      `Invalid ${field}.`,
    );
  requireValue(
    body.rating == null || (Number.isInteger(body.rating) && body.rating >= 1 && body.rating <= 5),
    "Rating must be 1–5.",
  );
  requireValue(
    body.notes == null || (typeof body.notes === "string" && body.notes.length <= 100000),
    "Notes must be at most 100,000 characters.",
  );
  for (const field of ["tags", "mistakes"] as const)
    requireValue(
      body[field] === undefined ||
        (Array.isArray(body[field]) &&
          body[field]!.length <= 100 &&
          body[field]!.every((s) => typeof s === "string" && s.length <= 200)),
      `Invalid ${field}.`,
    );
  requireValue(
    !body.playbookId || db.select().from(playbooks).where(eq(playbooks.id, body.playbookId)).get(),
    "Playbook not found.",
  );
  requireValue(
    body.followedPlan == null || typeof body.followedPlan === "boolean",
    "Invalid followedPlan.",
  );
  requireValue(
    body.emotion == null || (typeof body.emotion === "string" && body.emotion.length <= 40),
    "Invalid emotion.",
  );
  requireValue(
    body.marketPhase == null || MARKET_PHASES.includes(body.marketPhase),
    "Invalid market phase.",
  );
  requireValue(
    body.entryType == null || ENTRY_TYPES.includes(body.entryType as (typeof ENTRY_TYPES)[number]),
    "Invalid entry type.",
  );
  requireValue(
    body.planAdherenceScore == null ||
      (Number.isInteger(body.planAdherenceScore) &&
        body.planAdherenceScore >= 1 &&
        body.planAdherenceScore <= 4),
    "Process note must be 1–4.",
  );
  requireValue(
    body.inlineReviewed === undefined || typeof body.inlineReviewed === "boolean",
    "Invalid inlineReviewed.",
  );
  const patch: Partial<typeof trades.$inferInsert> = {};
  if (body.marketPhase !== undefined) patch.marketPhase = body.marketPhase || null;
  if (body.followedPlan !== undefined) patch.followedPlan = body.followedPlan;
  if (body.emotion !== undefined) patch.emotion = body.emotion || null;
  if (body.notes !== undefined) patch.notes = body.notes;
  if (body.tags !== undefined) patch.tagsJson = JSON.stringify(body.tags);
  if (body.mistakes !== undefined) patch.mistakesJson = JSON.stringify(body.mistakes);
  if (body.playbookId !== undefined) patch.playbookId = body.playbookId;
  if (body.rating !== undefined) patch.rating = body.rating;
  if (body.stopLoss !== undefined) patch.stopLoss = body.stopLoss;
  if (body.profitTarget !== undefined) patch.profitTarget = body.profitTarget;
  if (body.reviewed !== undefined) patch.reviewedAt = body.reviewed ? nowIso() : null;
  if (body.entryType !== undefined) patch.entryType = body.entryType;
  if (body.planAdherenceScore !== undefined) patch.planAdherenceScore = body.planAdherenceScore;
  if (body.inlineReviewed !== undefined)
    patch.inlineReviewedAt = body.inlineReviewed ? nowIso() : null;

  // A trade executed to plan carries no mistake, even a lost one (article 031).
  const followed = body.followedPlan !== undefined ? body.followedPlan : row.followedPlan;
  if (body.mistakes !== undefined || body.followedPlan === true) {
    const kept = mistakesFor(followed, body.mistakes ?? JSON.parse(row.mistakesJson ?? "[]"));
    patch.mistakesJson = JSON.stringify(kept);
    patch.errorCategory = kept[0] ?? null;
  }
  // The quadrant is stamped when the process is judged or the review is marked.
  if (body.followedPlan !== undefined || body.inlineReviewed === true)
    patch.processOutcomeQuadrant = quadrantOf(followed, rowToTrade(row).status);

  if (!Object.keys(patch).length) return ok({ updated: true });
  db.update(trades).set(patch).where(eq(trades.key, decoded)).run();
  return ok({ updated: true });
});

export const DELETE = handler(async (_request: Request, { params }: Params) => {
  const { key } = await params;
  const row = getTradeByKey(key);
  if (!row) return bad("Trade not found", 404);
  // Deleting a trade means deleting its executions; the rebuild removes the row.
  deleteExecutionsForTrades(row.accountId, JSON.parse(row.executionIdsJson) as string[]);
  return ok({ deleted: true });
});
