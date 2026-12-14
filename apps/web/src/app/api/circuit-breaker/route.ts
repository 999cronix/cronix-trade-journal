import { dayKeyOf, readFilters } from "@cronix/journal-core";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";
import { getTimeZone } from "@/server/settings";
import { getRulebook, patchRulebook } from "@/server/rulebook";
import { contingencyRule } from "@/lib/rulebook";
import { queryTrades } from "@/server/trades-query";
import { eq } from "drizzle-orm";
import { db, sessionRoutines } from "@/db";
import { effectiveDailyLoss } from "@/lib/inline-review";
import { checkBreaker, parseLimits, type BreakerLimits } from "@/lib/circuit-breaker";

/** The breaker limits live in the rulebook (WB-05); /rules edits the same values. */
const limits = (): BreakerLimits => {
  const { streak, maxTrades, dailyLoss, windowTrades, cutPct } = getRulebook();
  return { streak, maxTrades, dailyLoss, windowTrades, cutPct };
};

/** GET /api/circuit-breaker?accounts=… -> today's trades checked against the limits. */
export const GET = handler((request: Request) => {
  const params = new URL(request.url).searchParams;
  const accounts = params.get("accounts");
  const { trades } = queryTrades(readFilters(new URLSearchParams(accounts ? { accounts } : {})));
  const timeZone = getTimeZone();
  const today = dayKeyOf(nowIso(), timeZone);
  const current = limits();
  // WB-21: "Max risk today" in the day routine replaces the daily loss for that day only
  const maxRisk =
    db.select().from(sessionRoutines).where(eq(sessionRoutines.date, today)).get()?.maxRisk ?? null;
  const dailyLossToday = effectiveDailyLoss(current.dailyLoss, maxRisk);
  const result = checkBreaker(
    trades.filter((t) => dayKeyOf(t.openedAt, timeZone) === today),
    { ...current, dailyLoss: dailyLossToday },
  );
  // WB-06: the rule Felix wrote for a losing streak is shown with the alert
  const rule = contingencyRule(getRulebook(), "streakLoss");
  return ok({
    limits: current,
    dailyLossToday,
    ...result,
    alerts: result.alerts.map((a) => (a.kind === "streak-loss" && rule ? { ...a, rule } : a)),
  });
});

/** PUT { streak, maxTrades, dailyLoss } -> new limits. */
export const PUT = handler(async (request: Request) => {
  const parsed = parseLimits(await readJsonBody<LooseBody>(request));
  requireValue(parsed, "Streak must be 2–20; max trades and daily loss positive or empty.");
  patchRulebook({
    streak: parsed.streak,
    maxTrades: parsed.maxTrades,
    dailyLoss: parsed.dailyLoss,
  });
  return ok({ limits: parsed });
});
