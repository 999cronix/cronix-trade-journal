import { and, gte, inArray, lte } from "drizzle-orm";
import { dayKeyOf, readFilters } from "@cronix/journal-core";
import { db, sessionRoutines, tradePlans } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { selectKnowledge } from "@/server/kb-index";
import { runMentor } from "@/server/mentor";
import { storedWeeks, tradeWeek } from "@/server/news-weeks";
import { contextRecord, tradeContexts } from "@/server/trade-context";
import { nowIso } from "@/server/ids";
import { getSetting, getTimeZone } from "@/server/settings";
import { queryTrades } from "@/server/trades-query";
import { checkBreaker, DEFAULT_LIMITS } from "@/lib/circuit-breaker";
import { getRulebook } from "@/server/rulebook";
import { disciplineReport } from "@/lib/discipline";
import { instrumentClass } from "@/lib/kb";
import { sessionSignals } from "@/lib/mentor-signals";
import { WEEKLY_SHAPE, WEEKLY_TASK, processFacts, weeklyFacts } from "@/lib/weekly-facts";

/** POST { accounts? } -> a grounded review of the last 7 days and one task for next week. */
export const POST = handler(async (request: Request) => {
  const { accounts } = (await readJsonBody<LooseBody>(request, { optional: true })) as {
    accounts?: string;
  };
  if (accounts != null && typeof accounts !== "string") return bad("Invalid accounts");
  const timeZone = getTimeZone();
  const to = dayKeyOf(nowIso(), timeZone);
  const from = dayKeyOf(new Date(Date.now() - 6 * 86_400_000).toISOString(), timeZone);
  const { rows, trades } = queryTrades(
    readFilters(new URLSearchParams({ from, to, ...(accounts ? { accounts } : {}) })),
  );
  if (trades.length === 0)
    return ok({
      review: "Not enough data: no closed trades in the last 7 days.",
      unverified: [],
      sources: [],
      from,
      to,
    });
  const keys = rows.map((r) => r.key);
  const planVerdict = new Map(
    (keys.length
      ? db
          .select({ key: tradePlans.tradeKey, followed: tradePlans.followedPlan })
          .from(tradePlans)
          .where(inArray(tradePlans.tradeKey, keys))
          .all()
      : []
    ).map((p) => [p.key, p.followed]),
  );
  const report = disciplineReport(
    rows.map((row, i) => ({
      trade: trades[i]!,
      followed: row.followedPlan ?? planVerdict.get(row.key) ?? null,
      emotion: row.emotion,
    })),
  );
  const { streak, maxTrades, dailyLoss, windowTrades, cutPct } = getRulebook();
  const limits = { ...DEFAULT_LIMITS, streak, maxTrades, dailyLoss, windowTrades, cutPct };
  const byDay = new Map<string, typeof trades>();
  for (const t of trades) {
    const day = dayKeyOf(t.openedAt, timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), t]);
  }
  const breakerDays = [...byDay.values()].filter(
    (day) => checkBreaker(day, limits).alerts.length > 0,
  ).length;
  const signals = sessionSignals(
    trades.map((t) => ({
      openedAt: t.openedAt,
      closedAt: t.closedAt ?? null,
      netPnl: t.netPnl,
      mistakes: t.annotations?.mistakes ?? [],
    })),
    breakerDays > 0,
  );
  // what kind of week it was, and how he did in the same kind of week before
  const weekTypes = storedWeeks().get(tradeWeek(new Date().toISOString()))?.types ?? null;
  const everything = queryTrades({});
  const contexts = await tradeContexts(
    everything.rows.map((r) => ({
      key: r.key,
      symbol: r.symbol,
      openedAt: r.openedAt,
      marketPhase: r.marketPhase,
    })),
  );
  // what he wrote himself in the daily routine
  const routines = db
    .select()
    .from(sessionRoutines)
    .where(and(gte(sessionRoutines.date, from), lte(sessionRoutines.date, to)))
    .all();
  const count = (pred: (r: (typeof routines)[number]) => boolean) => routines.filter(pred).length;
  const routineLines = routines.length
    ? [
        `ROUTINE he wrote: ${routines.length} days; bias written ${count((r) => !!r.bias.trim())}, max trades set ${count((r) => r.maxTrades != null)}; his answer "plan followed": yes ${count((r) => r.followed === true)}, no ${count((r) => r.followed === false)}; emotions he named: ${
          routines
            .map((r) => r.emotion)
            .filter(Boolean)
            .join(", ") || "none"
        }`,
      ]
    : ["ROUTINE he wrote: none this week"];
  const tomorrow = routines
    .filter((r) => r.tomorrow.trim())
    .map((r) => `${r.date}: ${r.tomorrow.trim()}`)
    .join("\n");
  const weekTypeLines = [
    `This week (journal): ${weekTypes ? weekTypes.join(" · ") : "not seen by the journal"}`,
    ...(weekTypes
      ? [
          "YOUR RECORD in this kind of week (all weeks the journal saw):",
          ...contextRecord(everything.trades, contexts, {
            phase: null,
            read: null,
            week: "",
            weekTypes,
          }),
        ]
      : []),
  ];
  const cls = instrumentClass(trades.map((t) => t.symbol));
  const knowledge = selectKnowledge({
    terms: [
      ...report.brokenMistakes.map((m) => m.mistake),
      ...report.emotions.map((e) => e.emotion),
    ],
    signals,
    cls,
  });
  const { text, unverified, sources } = await runMentor({
    task: WEEKLY_TASK,
    facts: [
      weeklyFacts(from, to, report, breakerDays, signals),
      ...weekTypeLines,
      ...routineLines,
      ...processFacts({
        entryTypes: rows.map((r) => r.entryType),
        waitedTargetPct: getRulebook().waitedTargetPct,
        noTradeDaysWaited: count((r) => r.notradeWaited === true),
      }),
    ].join("\n"),
    note: tomorrow
      ? { tag: "trader_note", text: `What he wrote for "tomorrow":\n${tomorrow}` }
      : undefined,
    knowledge,
    traderRules: getSetting("aiKnowledge") ?? "",
    cls,
    shape: WEEKLY_SHAPE,
  });
  return ok({ review: text, unverified, sources, from, to });
});
