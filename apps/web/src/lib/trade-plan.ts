/**
 * Trade plans: the plan written before a trade, and how it compares with the trade that
 * was actually taken. Pure helpers shared by the API and the planner UI.
 */
import { CONTRACTS } from "./backtest";

export type PlanStatus = "planned" | "executed" | "not_triggered" | "missed" | "cancelled";
export const PLAN_STATUSES: readonly PlanStatus[] = [
  "planned",
  "executed",
  "not_triggered",
  "missed",
  "cancelled",
];
export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = {
  planned: "Planned",
  executed: "Executed",
  not_triggered: "Not triggered",
  missed: "Missed",
  cancelled: "Dropped",
};
export interface Scenario {
  if: string;
  then: string;
  /** Short name of the scenario, set by the 3-scenario template (B-130). */
  label?: string;
  /** B-130 "No reclaim, no trade": the entry waits for the reclaim. */
  reclaim_required?: boolean;
}

/** Seeded once; every plan shows these at the top so they are in view while executing. */
export const DEFAULT_PLAN_RULES = [
  "Risk 0.5% per trade, never more than 1%.",
  "The setup matches my criteria exactly, and I can state the reason in one sentence.",
  "I enter because of structure, not because of how I feel.",
  "I would take this trade even if my last 3 trades had not happened.",
  "Entry, stop, target and size are fixed before I click.",
  "I never move my stop further away.",
  "After 3 wins or 3 losses in a row I stop and step away from the screen.",
  "Tired, angry, anxious or frustrated: screen off.",
];

/** The trader's own read of the market, next to the phase the journal computes. */
export const MARKET_PHASES = ["Trend up", "Trend down", "Range", "Transition", "Seek & Destroy"];

export const EMOTIONS = [
  "Calm",
  "Focused",
  "Confident",
  "Impatient",
  "Anxious",
  "FOMO",
  "Frustrated",
  "Tired",
  "Euphoric",
  "Bored",
  "Wanting it back",
];

export const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "D"];

/** Dollar value of one point for a symbol: Settings multipliers first, then CME index futures. */
export function pointValue(symbol: string, multipliers: Record<string, number> = {}) {
  const s = symbol.trim().toUpperCase();
  if (multipliers[s]) return multipliers[s];
  const root = /^(MNQ|MES|NQ|ES)/.exec(s)?.[1] as keyof typeof CONTRACTS | undefined;
  return root ? CONTRACTS[root].pointValue : null;
}

export interface PlanLevels {
  direction: "long" | "short";
  entry: number | null;
  stop: number | null;
  target: number | null;
  size: number | null;
  riskAmount: number | null;
}

/** Distances, R:R and dollar risk of a plan. `error` explains levels on the wrong side. */
export function planMetrics(plan: PlanLevels, perPoint: number | null) {
  const { direction, entry, stop, target, size } = plan;
  const sign = direction === "long" ? 1 : -1;
  let error = "";
  if (entry != null && stop != null && (entry - stop) * sign <= 0)
    error = `Stop must be ${direction === "long" ? "below" : "above"} the entry.`;
  else if (entry != null && target != null && (target - entry) * sign <= 0)
    error = `Target must be ${direction === "long" ? "above" : "below"} the entry.`;
  const riskPts = entry != null && stop != null && !error ? Math.abs(entry - stop) : null;
  const rewardPts = entry != null && target != null && !error ? Math.abs(target - entry) : null;
  const rr = riskPts && rewardPts != null ? rewardPts / riskPts : null;
  const derived = riskPts != null && size && perPoint ? riskPts * size * perPoint : null;
  const riskUsd = plan.riskAmount ?? derived;
  const rewardUsd = riskUsd != null && rr != null ? riskUsd * rr : null;
  return { riskPts, rewardPts, rr, riskUsd, rewardUsd, error };
}

export interface ActualTrade {
  direction: "long" | "short";
  avgEntry: number;
  avgExit: number | null;
  quantity: number;
  netPnl: number;
  stopLoss: number | null;
}

/** Realised R against the planned dollar risk, and how far the fill slipped from the plan. */
export function planVsActual(plan: PlanLevels, riskUsd: number | null, trade: ActualTrade) {
  const sign = plan.direction === "long" ? 1 : -1;
  return {
    sameDirection: trade.direction === plan.direction,
    // positive = worse fill than planned
    entrySlip: plan.entry != null ? (trade.avgEntry - plan.entry) * sign : null,
    sizeDiff: plan.size != null ? trade.quantity - plan.size : null,
    stopMoved: plan.stop != null && trade.stopLoss != null && trade.stopLoss !== plan.stop,
    r: riskUsd ? trade.netPnl / riskUsd : null,
  };
}

/** Case-insensitive match over every written part of a plan. */
export function planMatches(
  plan: {
    symbol: string;
    thesis: string;
    confluences: string[];
    scenarios: Scenario[];
    invalidation: string;
    management: string;
    review: string;
    emotion: string;
  },
  query: string,
  extra = "",
) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    plan.symbol,
    plan.thesis,
    ...plan.confluences,
    ...plan.scenarios.flatMap((s) => [s.if, s.then]),
    plan.invalidation,
    plan.management,
    plan.review,
    plan.emotion,
    extra,
  ]
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}
