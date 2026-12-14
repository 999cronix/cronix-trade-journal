import { eq } from "drizzle-orm";
import { byPlaybook, byTag, tradeR, tradeRisk } from "@cronix/journal-core";
import { db, playbooks, tradePlans } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { selectKnowledge } from "@/server/kb-index";
import { runMentor } from "@/server/mentor";
import { contextFact, contextRecord, tradeContexts } from "@/server/trade-context";
import { autoEstimate } from "@/server/auto-excursions";
import { listExecutions } from "@/server/executions";
import { getPlanRules, toPlan } from "@/server/plans";
import { getMultipliers, getSetting } from "@/server/settings";
import { getTradeByKey, queryTrades, rowToTrade } from "@/server/trades-query";
import { CRITIQUE_SHAPE, CRITIQUE_TASK, critiqueFacts, recordLines } from "@/lib/critique-facts";
import { instrumentClass } from "@/lib/kb";
import { tradeSignals } from "@/lib/mentor-signals";

/**
 * Critique one trade against its plan, the standing rules, its strategy, the trader's own
 * record and the knowledge base sections that explain the symptoms the journal found.
 */
export const POST = handler(async (request: Request) => {
  const { key } = (await readJsonBody<LooseBody>(request)) as { key?: string };
  if (typeof key !== "string" || !key) return bad("key is required");
  const row = getTradeByKey(key);
  if (!row) return bad("Trade not found", 404);
  const trade = rowToTrade(row);
  const fills = listExecutions(row.accountId, trade.executionIds).sort((a, b) =>
    a.executedAt.localeCompare(b.executedAt),
  );
  const planRow = db.select().from(tradePlans).where(eq(tradePlans.tradeKey, key)).get();
  const plan = planRow ? toPlan(planRow) : null;
  const book = row.playbookId
    ? db.select().from(playbooks).where(eq(playbooks.id, row.playbookId)).get()
    : undefined;

  const tags = trade.annotations?.tags ?? [];
  const mistakes = trade.annotations?.mistakes ?? [];
  const followedPlan = row.followedPlan ?? plan?.followedPlan ?? null;
  const realizedR = tradeR(trade);
  if (trade.status === "open" || trade.avgExit == null)
    return ok({ critique: "Not judgeable: the trade is still open.", unverified: [], sources: [] });
  // how far it ran for and against him (local data or Binance), in money and in R
  const excursion = await autoEstimate(row);
  const riskUsd = tradeRisk(trade) ?? plan?.riskAmount ?? null;
  const inR = (v: number) => (riskUsd ? ` (${(v / riskUsd).toFixed(2)}R)` : "");
  const excursionFact = excursion
    ? `[Excursion] best open profit (MFE) ${excursion.mfe!.toFixed(2)}${inR(excursion.mfe!)}, worst open loss (MAE) ${excursion.mae!.toFixed(2)}${inR(excursion.mae!)}`
    : "[Excursion] unknown (no market data for this trade)";
  const signals = tradeSignals({
    mfe: excursion?.mfe ?? null,
    riskUsd,
    symbol: trade.symbol,
    direction: trade.direction,
    netPnl: trade.netPnl,
    avgEntry: trade.avgEntry,
    avgExit: trade.avgExit ?? null,
    quantity: trade.quantity,
    realizedR,
    stopLoss: row.stopLoss,
    openedAt: trade.openedAt,
    followedPlan,
    plan,
  });
  // his own record with this setup and these tags, over every closed trade
  const { rows: allRows, trades: all } = queryTrades({});
  const contexts = await tradeContexts(
    [...allRows, row].map((r) => ({
      key: r.key,
      symbol: r.symbol,
      openedAt: r.openedAt,
      marketPhase: r.marketPhase,
    })),
  );
  const context = contexts.get(row.key)!;
  const ownRecord = [
    ...recordLines(
      "Setup",
      byPlaybook(all)
        .filter((b) => book && b.key === book.id)
        .map((b) => ({ ...b, key: book!.name })),
    ),
    ...recordLines(
      "Tag",
      byTag(all).filter((b) => tags.includes(b.key)),
    ),
    ...contextRecord(all, contexts, context),
  ];

  const facts = critiqueFacts({
    trade: {
      symbol: trade.symbol,
      direction: trade.direction,
      status: trade.status,
      netPnl: trade.netPnl,
      grossPnl: trade.grossPnl,
      fees: trade.fees,
      avgEntry: trade.avgEntry,
      avgExit: trade.avgExit ?? null,
      quantity: trade.quantity,
      realizedR,
      stopLoss: row.stopLoss,
      profitTarget: row.profitTarget,
      rating: row.rating,
      tags,
      mistakes,
      notes: row.notes,
      followedPlan,
      emotion: row.emotion ?? null,
    },
    fills,
    plan,
    rules: getPlanRules(),
    playbook: book ? { name: book.name, rules: JSON.parse(book.rulesJson) as string[] } : null,
    signals,
    market: `${contextFact(context)}\n${excursionFact}`,
    ownRecord,
    multipliers: getMultipliers(),
  });
  const cls = instrumentClass([trade.symbol]);
  const knowledge = selectKnowledge({
    terms: [
      ...tags,
      ...mistakes,
      row.emotion ?? "",
      book?.name ?? "",
      (row.notes ?? "").slice(0, 600),
    ],
    signals,
    cls,
  });
  const { text, unverified, sources } = await runMentor({
    task: CRITIQUE_TASK,
    facts,
    knowledge,
    traderRules: getSetting("aiKnowledge") ?? "",
    cls,
    shape: CRITIQUE_SHAPE,
  });
  return ok({ critique: text, unverified, sources });
});
