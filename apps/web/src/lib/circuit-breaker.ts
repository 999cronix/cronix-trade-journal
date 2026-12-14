/**
 * Circuit breaker: hard stops decided before the session, checked against today's trades.
 * Deterministic on purpose: a streak or a loss limit needs counting, not interpretation.
 */
export interface BreakerLimits {
  /** Wins or losses in a row that force a pause. */
  streak: number;
  maxTrades: number | null;
  /** Positive dollar amount; today's net P&L at or below its negative stops the day. */
  dailyLoss: number | null;
  /** From the rulebook (WB-05): trades at reduced size after a streak, and the cut in %. */
  windowTrades?: number;
  cutPct?: number;
}
export const DEFAULT_LIMITS: BreakerLimits = { streak: 3, maxTrades: 3, dailyLoss: null };

export interface DayTrade {
  status: string;
  netPnl: number;
  closedAt?: string | null;
}
export interface BreakerAlert {
  kind: "streak-loss" | "streak-win" | "max-trades" | "daily-loss";
  message: string;
  /** The if-then rule written in the rulebook for this trigger (WB-06), shown with the alert. */
  rule?: string;
}

export function checkBreaker(today: DayTrade[], limits: BreakerLimits) {
  const closed = today
    .filter((t) => t.status !== "open" && t.closedAt)
    .sort((a, b) => a.closedAt!.localeCompare(b.closedAt!));
  const netPnl = closed.reduce((s, t) => s + t.netPnl, 0);
  // the running streak from the latest trade back; a breakeven ends it
  let streak: { kind: "win" | "loss"; count: number } | null = null;
  for (let i = closed.length - 1; i >= 0; i--) {
    const kind = closed[i]!.status;
    if (kind !== "win" && kind !== "loss") break;
    if (!streak) streak = { kind, count: 1 };
    else if (streak.kind === kind) streak.count++;
    else break;
  }
  const window = limits.windowTrades ?? 2;
  const cut = limits.cutPct ?? 50;
  const reduced = cut === 50 ? "halve your size" : `cut your size by ${cut}%`;
  const alerts: BreakerAlert[] = [];
  if (limits.dailyLoss && netPnl <= -limits.dailyLoss)
    alerts.push({
      kind: "daily-loss",
      message: `Daily loss limit hit (-$${Math.round(-netPnl)} of -$${limits.dailyLoss}). Screen off for today.`,
    });
  if (limits.maxTrades && today.length >= limits.maxTrades)
    alerts.push({
      kind: "max-trades",
      message: `Max trades for today reached (${today.length}/${limits.maxTrades}). Done for the day.`,
    });
  if (streak && streak.count >= limits.streak)
    alerts.push({
      kind: streak.kind === "loss" ? "streak-loss" : "streak-win",
      message:
        streak.kind === "loss"
          ? `${streak.count} losses in a row. Stop, step away for at least 5 minutes and ${reduced} for the next ${window} trades.`
          : `${streak.count} wins in a row. You are not the trader who wrote the rules right now: pause 5 minutes and ${reduced} for the next ${window} trades.`,
    });
  return { trades: today.length, netPnl, streak, alerts };
}

export function parseLimits(value: unknown): BreakerLimits | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const optional = (n: unknown) =>
    n === null || (typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1e9);
  if (!(Number.isInteger(v.streak) && (v.streak as number) >= 2 && (v.streak as number) <= 20))
    return null;
  if (!optional(v.maxTrades) || !optional(v.dailyLoss)) return null;
  return {
    streak: v.streak as number,
    maxTrades: v.maxTrades as number | null,
    dailyLoss: v.dailyLoss as number | null,
  };
}
