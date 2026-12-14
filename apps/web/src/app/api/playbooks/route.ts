import { safeJsonParse } from "@/lib/safe-json";
import { FOCUS_SETUP_MAX, isCleanRep, playbookBodyError } from "@/lib/playbook-templates";
import { asc, eq } from "drizzle-orm";
import { backtestTrades, db, playbooks, trades, tradeRuleChecks } from "@/db";
import { RequestError, handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";

export const GET = handler(() => {
  const rows = db.select().from(playbooks).orderBy(asc(playbooks.createdAt)).all();
  const tradeCount = new Map<string, number>();
  const tradeRows = db
    .select({ key: trades.key, playbookId: trades.playbookId, followedPlan: trades.followedPlan })
    .from(trades)
    .all();
  for (const trade of tradeRows) {
    if (trade.playbookId)
      tradeCount.set(trade.playbookId, (tradeCount.get(trade.playbookId) ?? 0) + 1);
  }
  const checksByTrade = new Map<string, { rule: string; followed: boolean }[]>();
  for (const check of db.select().from(tradeRuleChecks).all()) {
    const key = `${check.playbookId}\u0000${check.tradeKey}`;
    checksByTrade.set(key, [...(checksByTrade.get(key) ?? []), check]);
  }
  const backtestCount = new Map<string, number>();
  for (const bt of db
    .select({ playbookId: backtestTrades.playbookId })
    .from(backtestTrades)
    .all()) {
    if (bt.playbookId)
      backtestCount.set(bt.playbookId, (backtestCount.get(bt.playbookId) ?? 0) + 1);
  }
  return ok({
    playbooks: rows.map(({ rulesJson, prerequisitesJson, triggersJson, mistakesJson, ...row }) => {
      const rules = safeJsonParse<string[]>(rulesJson, []);
      const cleanReps = tradeRows.filter(
        (trade) =>
          trade.playbookId === row.id &&
          isCleanRep({
            rules,
            checks: checksByTrade.get(`${row.id}\u0000${trade.key}`) ?? [],
            followedPlan: trade.followedPlan === true,
          }),
      ).length;
      return {
        ...row,
        rules,
        prerequisites: safeJsonParse<string[]>(prerequisitesJson, []),
        triggers: safeJsonParse<string[]>(triggersJson, []),
        mistakes: safeJsonParse<string[]>(mistakesJson, []),
        tradeCount: tradeCount.get(row.id) ?? 0,
        cleanReps,
        backtestCount: backtestCount.get(row.id) ?? 0,
      };
    }),
  });
});

export const POST = handler(async (request: Request) => {
  const body = await readJsonBody<LooseBody>(request);
  const problem = playbookBodyError(body, false);
  requireValue(problem === null, problem ?? "Invalid playbook.");
  if (body.isFocusSetup === true) {
    const focus = db
      .select({ id: playbooks.id })
      .from(playbooks)
      .where(eq(playbooks.isFocusSetup, true))
      .all();
    if (focus.length >= FOCUS_SETUP_MAX)
      throw new RequestError(`At most ${FOCUS_SETUP_MAX} focus setups.`, 409, "CONFLICT");
  }
  const id = newId();
  db.insert(playbooks)
    .values({
      id,
      name: body.name,
      description: body.description ?? "",
      rulesJson: JSON.stringify(body.rules ?? []),
      createdAt: nowIso(),
      direction: body.direction ?? "both",
      marketRegime: body.marketRegime ?? "",
      prerequisitesJson: JSON.stringify(body.prerequisites ?? []),
      triggersJson: JSON.stringify(body.triggers ?? []),
      entryRule: body.entryRule ?? "",
      stopRule: body.stopRule ?? "",
      targetsRule: body.targetsRule ?? "",
      managementRule: body.managementRule ?? "",
      invalidation: body.invalidation ?? "",
      mistakesJson: JSON.stringify(body.mistakes ?? []),
      source: body.source ?? "",
      repGoal: body.repGoal ?? 100,
      isFocusSetup: body.isFocusSetup === true,
    })
    .run();
  return ok({ id });
});
