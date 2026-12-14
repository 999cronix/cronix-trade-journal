/**
 * WB-26/27, WB-43 b: the weekly reflection card's data. The answers live in `reflection_entries`
 * and are only read by this module and its route; the AI routes never import it.
 */
import { and, eq, gte, lte, ne } from "drizzle-orm";
import { dayKeyOf, tradeR, tradeRisk } from "@cronix/journal-core";
import { db, journalDays, reflectionEntries, sessionRoutines, tradePlans, trades } from "@/db";
import { requireValue } from "./api";
import { newId, nowIso } from "./ids";
import { getTimeZone } from "./settings";
import { queryTrades } from "./trades-query";
import { text } from "./validation";
import {
  BEST_TAG,
  EXTRA_KEYS,
  REFLECTION_CHOICES,
  REFLECTION_POOL,
  buildFacts,
  isLeakKey,
  isReflectionKey,
  isoWeekKey,
  pickQuestions,
  topLeak,
  weekBounds,
} from "@/lib/reflection";

type Scope = "week" | "month";
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = (s.length - 1) / 2;
  return (s[Math.floor(mid)]! + s[Math.ceil(mid)]!) / 2;
};

export const currentWeekKey = () => isoWeekKey(dayKeyOf(nowIso(), getTimeZone()));

const entriesOf = (scope: Scope, period: string) =>
  db
    .select()
    .from(reflectionEntries)
    .where(and(eq(reflectionEntries.scope, scope), eq(reflectionEntries.periodKey, period)))
    .all();

/** Everything the weekly card shows: 3 questions with their facts, last answers and the week's leak. */
export function getWeekReflection(period: string) {
  const bounds = weekBounds(period);
  requireValue(bounds, "Invalid week.");
  const tz = getTimeZone();
  const { rows, trades: annotated } = queryTrades({});
  const dayOf = (iso: string) => dayKeyOf(iso, tz);
  const items = rows.map((row, i) => ({ row, trade: annotated[i]!, day: dayOf(row.openedAt) }));
  const inWeek = items.filter(
    (x) => x.trade.status !== "open" && x.day >= bounds.from && x.day <= bounds.to,
  );
  const before = items.filter(
    (x) => x.trade.status !== "open" && x.day >= addDays(bounds.from, -28) && x.day < bounds.from,
  );
  const days = new Set(inWeek.map((x) => x.day));
  const routines = db
    .select()
    .from(sessionRoutines)
    .where(and(gte(sessionRoutines.date, bounds.from), lte(sessionRoutines.date, bounds.to)))
    .all();
  const notes = db
    .select()
    .from(journalDays)
    .where(and(gte(journalDays.date, bounds.from), lte(journalDays.date, bounds.to)))
    .all();
  const reviewed = new Set(
    routines.filter((r) => r.followed !== null || r.tomorrow.trim()).map((r) => r.date),
  );
  const journaled = new Set([
    ...routines.map((r) => r.date),
    ...notes.filter((n) => n.note.trim()).map((n) => n.date),
  ]);
  const inDays = (set: Set<string>) => [...days].filter((d) => set.has(d)).length;
  const risks = (xs: typeof inWeek) =>
    xs.flatMap((x) => {
      const r = tradeRisk(x.trade);
      return r === null ? [] : [r];
    });
  const weekRisks = risks(inWeek);
  const tagCounts: Record<string, number> = {};
  for (const x of inWeek)
    for (const m of new Set(x.trade.annotations?.mistakes ?? []))
      tagCounts[m] = (tagCounts[m] ?? 0) + 1;
  const missedPlans = db
    .select({ plannedAt: tradePlans.plannedAt })
    .from(tradePlans)
    .where(eq(tradePlans.status, "missed"))
    .all()
    .filter((p) => dayOf(p.plannedAt) >= bounds.from && dayOf(p.plannedAt) <= bounds.to).length;
  const losses = inWeek.filter((x) => x.trade.status === "loss");
  const facts = buildFacts({
    trades: inWeek.length,
    tradingDays: days.size,
    reviewedDays: inDays(reviewed),
    journalDays: inDays(journaled),
    forced: inWeek.filter((x) => x.row.entryType === "forced").length,
    typed: inWeek.filter((x) => x.row.entryType === "waited" || x.row.entryType === "forced")
      .length,
    riskAvg: weekRisks.length ? weekRisks.reduce((a, b) => a + b, 0) / weekRisks.length : null,
    riskMedianBefore: median(risks(before)),
    missedPlans,
    lossTrades: losses.length,
    lossWithoutNote: losses.filter((x) => !(x.row.notes ?? "").trim()).length,
    tagCounts,
  });
  const sumR = inWeek.reduce((a, x) => a + (tradeR(x.trade) ?? 0), 0);
  const last3 = inWeek.slice(-3);
  const plusWeek = sumR > 0 || (last3.length === 3 && last3.every((x) => x.trade.status === "win"));
  const entries = entriesOf("week", period);
  const earlier = db
    .select()
    .from(reflectionEntries)
    .where(and(eq(reflectionEntries.scope, "week"), ne(reflectionEntries.periodKey, period)))
    .all();
  const answeredIcarus = earlier
    .filter((e) => e.questionKey.startsWith("icarus_") && e.choice)
    .map((e) => e.questionKey);
  const previous = isoWeekKey(addDays(bounds.from, -7));
  const lastAction =
    entriesOf("week", previous)
      .find((e) => e.questionKey === "action")
      ?.answer.trim() || null;
  const best = [...inWeek]
    .filter((x) => x.row.followedPlan === true && x.row.rating != null)
    .sort((a, b) => b.row.rating! - a.row.rating!)[0];
  const label = (x: (typeof inWeek)[number]) => `${x.trade.symbol} ${x.trade.direction} ${x.day}`;
  return {
    period,
    ...bounds,
    plusWeek,
    questions: pickQuestions(period, { plusWeek, answeredIcarus }).map((key) => ({
      key,
      text: REFLECTION_POOL.find((q) => q.key === key)!.text,
      fact: facts[key].text,
      badShare: facts[key].badShare,
    })),
    entries: Object.fromEntries(
      entries.map((e) => [e.questionKey, { answer: e.answer, choice: e.choice }]),
    ),
    topLeak: topLeak(inWeek.map((x) => x.trade.annotations?.mistakes ?? [])),
    lastAction,
    suggestedBest: best ? best.row.key : null,
    trades: [...inWeek]
      .reverse()
      .slice(0, 60)
      .map((x) => ({ key: x.row.key, label: label(x) })),
  };
}

const tagsOf = (json: string | null): string[] => {
  try {
    const parsed = JSON.parse(json ?? "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};
const setBestTag = (key: string, on: boolean) => {
  const row = db.select({ tags: trades.tagsJson }).from(trades).where(eq(trades.key, key)).get();
  if (!row) return;
  const tags = tagsOf(row.tags).filter((t) => t !== BEST_TAG);
  db.update(trades)
    .set({ tagsJson: JSON.stringify(on ? [...tags, BEST_TAG] : tags) })
    .where(eq(trades.key, key))
    .run();
};

/** Saves one answer (upsert on scope, period, question). `choice: null` clears the choice. */
export function saveReflection(b: Record<string, unknown>) {
  requireValue(b.scope === "week" || b.scope === "month", "Unknown scope.");
  const scope = b.scope as Scope;
  const period = b.period;
  requireValue(
    typeof period === "string" &&
      (scope === "week" ? weekBounds(period) !== null : /^\d{4}-(0[1-9]|1[0-2])$/.test(period)),
    "Invalid period.",
  );
  const key = b.key;
  requireValue(
    isReflectionKey(key) || (EXTRA_KEYS as readonly unknown[]).includes(key),
    "Unknown question.",
  );
  const current = db
    .select()
    .from(reflectionEntries)
    .where(
      and(
        eq(reflectionEntries.scope, scope),
        eq(reflectionEntries.periodKey, period as string),
        eq(reflectionEntries.questionKey, key as string),
      ),
    )
    .get();
  let answer = current?.answer ?? "";
  if (b.answer !== undefined) {
    requireValue(text(b.answer, 4000), "Answer too long.");
    answer = b.answer as string;
  }
  let choice = current?.choice ?? null;
  if (b.choice !== undefined) {
    const c = b.choice;
    if (c !== null) {
      if (isReflectionKey(key))
        requireValue(REFLECTION_CHOICES.includes(c as never), "Choose yes, no or unsure.");
      else if (key === "leak_name") requireValue(isLeakKey(c), "Unknown leak.");
      else if (key === "best_trade")
        requireValue(
          typeof c === "string" &&
            db.select({ key: trades.key }).from(trades).where(eq(trades.key, c)).get(),
          "Trade not found.",
        );
      else requireValue(false, "This entry has no choice.");
    }
    if (key === "best_trade") {
      if (choice && choice !== c) setBestTag(choice, false);
      if (typeof c === "string") setBestTag(c, true);
    }
    choice = c as string | null;
  }
  const now = nowIso();
  db.insert(reflectionEntries)
    .values({
      id: newId(),
      scope,
      periodKey: period as string,
      questionKey: key as string,
      answer,
      choice,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [reflectionEntries.scope, reflectionEntries.periodKey, reflectionEntries.questionKey],
      set: { answer, choice, updatedAt: now },
    })
    .run();
  return { key, answer, choice };
}
