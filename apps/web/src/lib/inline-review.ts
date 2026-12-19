/**
 * The day around the trades (PKG-14): the state before the session, the day plan, and the
 * review of each trade on /journal/[date]. Pure on purpose: the pages, the API and the tests
 * share it. Process is judged apart from the result (article 031).
 */

export type Quadrant = "followed_won" | "followed_lost" | "broke_lost" | "broke_won";
export const QUADRANTS: readonly Quadrant[] = [
  "followed_won",
  "followed_lost",
  "broke_lost",
  "broke_won",
];

export const QUADRANT_TEXT: Record<
  Quadrant,
  { label: string; sentence: string; tone: "neutral" | "warn" }
> = {
  followed_won: {
    label: "Followed · Won",
    sentence: "Followed the plan · Won — A good trade. Do exactly this again.",
    tone: "neutral",
  },
  followed_lost: {
    label: "Followed · Lost",
    sentence: "Followed the plan · Lost — Also a good trade. Nothing to fix.",
    tone: "neutral",
  },
  broke_lost: {
    label: "Broke · Lost",
    sentence: "Broke the plan · Lost — A bad trade with a bad result. Name the mistake.",
    tone: "neutral",
  },
  broke_won: {
    label: "Broke · Won",
    sentence: "BROKE THE PLAN · WON — The most dangerous trade there is. Do not reward the habit.",
    tone: "warn",
  },
};

/** Followed plan x result. Not judged, breakeven and open trades have no quadrant. */
export function quadrantOf(followed: boolean | null, status: string): Quadrant | null {
  if (followed === null || (status !== "win" && status !== "loss")) return null;
  const won = status === "win";
  return followed ? (won ? "followed_won" : "followed_lost") : won ? "broke_won" : "broke_lost";
}

/** Neutral mistake tags (no profile): the first line the trader meets while reviewing. */
export const MISTAKE_TAGS = [
  "Moved stop",
  "Entered early",
  "Over-sized",
  "Revenge",
  "Chased",
  "Needed approval",
  "Held past target",
] as const;

/** A trade executed to plan has no mistake, even when it lost: "log it and move on". */
export function mistakesFor(followed: boolean | null, mistakes: string[]): string[] {
  return followed === true ? [] : mistakes;
}

export const ENTRY_TYPES = ["waited", "forced", "unsure"] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
export const ENTRY_TYPE_LABEL: Record<EntryType, string> = {
  waited: "Waited",
  forced: "Forced",
  unsure: "Unsure",
};

/** Process note 1..4 for the keyboard, one number per trade. */
export const PROCESS_NOTES = [
  { score: 1, label: "Off plan" },
  { score: 2, label: "Mostly off" },
  { score: 3, label: "Mostly to plan" },
  { score: 4, label: "By the book" },
] as const;

/** A deviation above this many R counts as a leak. */
export const LEAK_R = 0.15;

export interface PlanLevelsLite {
  direction: "long" | "short";
  entry: number | null;
  stop: number | null;
  size: number | null;
}
export interface Leak {
  kind: "entry" | "stop" | "size";
  /** deviation in R (size: in multiples of the planned risk) */
  r: number;
  message: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Plan against what was actually taken: entry, stop and size, in R of the planned risk. */
export function computePlanVsActualLeak(
  plan: PlanLevelsLite,
  trade: { avgEntry: number; stopLoss: number | null; quantity: number },
): { leaks: Leak[]; hasLeak: boolean } {
  const leaks: Leak[] = [];
  const unit = plan.entry !== null && plan.stop !== null ? Math.abs(plan.entry - plan.stop) : 0;
  if (unit > 0 && plan.entry !== null && plan.stop !== null) {
    const entryR = Math.abs(trade.avgEntry - plan.entry) / unit;
    if (entryR > LEAK_R)
      leaks.push({
        kind: "entry",
        r: entryR,
        message: `Entry ${trade.avgEntry} vs plan ${plan.entry} (${round(entryR)}R off)`,
      });
    if (trade.stopLoss !== null) {
      const stopR = Math.abs(trade.stopLoss - plan.stop) / unit;
      if (stopR > LEAK_R) {
        const wider =
          plan.direction === "long" ? trade.stopLoss < plan.stop : trade.stopLoss > plan.stop;
        leaks.push({
          kind: "stop",
          r: stopR,
          message: `Stop ${trade.stopLoss} vs plan ${plan.stop}: ${wider ? "wider" : "tighter"} by ${round(stopR)}R`,
        });
      }
    }
  }
  if (plan.size !== null && plan.size > 0) {
    const sizeR = Math.abs(trade.quantity / plan.size - 1);
    if (sizeR > LEAK_R)
      leaks.push({
        kind: "size",
        r: sizeR,
        message: `Size ${trade.quantity} vs plan ${plan.size} (${trade.quantity > plan.size ? "bigger" : "smaller"})`,
      });
  }
  return { leaks, hasLeak: leaks.length > 0 };
}

export interface ReviewedTrade {
  followedPlan: boolean | null;
  status: string;
  score: number | null;
  entryType: string | null;
  reviewed: boolean;
}

/** The day's review in numbers: Bad Process / Win is counted apart from disciplined wins. */
export function summarizeDayReview(trades: ReviewedTrade[]) {
  const counts: Record<Quadrant, number> = {
    followed_won: 0,
    followed_lost: 0,
    broke_lost: 0,
    broke_won: 0,
  };
  for (const t of trades) {
    const q = quadrantOf(t.followedPlan, t.status);
    if (q) counts[q]++;
  }
  const scores = trades.map((t) => t.score).filter((s): s is number => s !== null);
  return {
    counts,
    badProcessWins: counts.broke_won,
    adherenceAvg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    reviewed: trades.filter((t) => t.reviewed).length,
    total: trades.length,
  };
}

/** Waited / (Waited + Forced); "tracking" until 10 such trades, then ok or below the target. */
export function waitedShare(
  entryTypes: (string | null)[],
  targetPct: number,
  minTrades = 10,
): { waited: number; forced: number; pct: number | null; status: "tracking" | "ok" | "below" } {
  const waited = entryTypes.filter((t) => t === "waited").length;
  const forced = entryTypes.filter((t) => t === "forced").length;
  const n = waited + forced;
  const pct = n ? (waited / n) * 100 : null;
  const status = n < minTrades || pct === null ? "tracking" : pct < targetPct ? "below" : "ok";
  return { waited, forced, pct, status };
}

export interface DayRoutineLite {
  stateBefore: string;
  clarity: string;
}

/** Execute is locked today until both the state and the context are set; other days are free. */
export function executeLocked(routine: DayRoutineLite | null, isToday: boolean): boolean {
  if (!isToday) return false;
  return !routine || !routine.stateBefore || !routine.clarity;
}

/** What the day's state and context decide: standard risk, reduced risk, or stay flat. */
export function riskForDay(
  rb: { maxRiskPct: number; learning: boolean; learningRiskPct: number; reducedRiskPct: number },
  stateBefore: string,
  clarity: string,
): { kind: "standard" | "reduced" | "flat"; pct: number | null; hint: string } {
  const hint =
    stateBefore === "yellow"
      ? "Reduce size"
      : stateBefore === "red"
        ? "Your own rule: unsure or unfit means do not trade"
        : "";
  if (clarity === "unclear") return { kind: "flat", pct: null, hint };
  if (clarity === "mixed") return { kind: "reduced", pct: rb.reducedRiskPct, hint };
  return {
    kind: "standard",
    pct: rb.learning ? rb.learningRiskPct : rb.maxRiskPct,
    hint,
  };
}

/** "Prepared": a written bias, levels and scenarios. A badge, never a block. */
export function isPrepared(r: { bias: string; levels: string; scenarios: string }): boolean {
  return !!(r.bias.trim() && r.levels.trim() && r.scenarios.trim());
}

/** WB-22 "Open loops today" (B-183): the facts the day already has for the closing list. */
export function openLoopFacts(
  trades: { netPnl?: number; followedPlan?: boolean | null }[],
  prepared: boolean,
): { losses: number; mistakes: number; prepared: boolean } {
  return {
    losses: trades.filter((t) => (t.netPnl ?? 0) < 0).length,
    mistakes: trades.filter((t) => t.followedPlan === false).length,
    prepared,
  };
}

/** The day's own "Max risk today" replaces the rulebook daily loss for that day. */
export function effectiveDailyLoss(
  dailyLoss: number | null,
  maxRisk: number | null,
): number | null {
  return maxRisk !== null && maxRisk > 0 ? maxRisk : dailyLoss;
}

/** "Plan followed today?": yes when every trade of the day was judged yes, no on any no. */
export function dayPlanFollowedDefault(
  trades: { followedPlan?: boolean | null }[],
): boolean | null {
  if (!trades.length) return null;
  if (trades.some((t) => t.followedPlan === false)) return false;
  return trades.every((t) => t.followedPlan === true) ? true : null;
}

export const STATE_REASONS = {
  yellow: ["Tired", "Unsure"],
  red: ["Angry", "Anxious", "Frustrated"],
} as const;
export const ALL_STATE_REASONS: readonly string[] = [...STATE_REASONS.yellow, ...STATE_REASONS.red];
