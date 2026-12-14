/**
 * Symptoms the journal can prove from its own data. The code decides that a symptom is there;
 * the mentor only explains it with the knowledge base sections that list the same signal.
 */
import { instrumentClass } from "./kb";

const berlinClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** Minute of the day in Berlin, summer and winter time included. */
const berlinMinuteOfDay = (t: number) => {
  const parts = berlinClock.formatToParts(new Date(t));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
};

export const SIGNAL_TEXT: Record<string, string> = {
  "no-plan": "no plan was written before the trade",
  "plan-broken-win": "the plan was broken and the trade won",
  "plan-followed-loss": "the plan was followed and the trade lost",
  "be-exit": "closed at about break-even",
  "gave-back": "was 1R or more in profit, then closed near zero or worse",
  "early-exit": "won, but closed well before the planned target",
  "stop-moved": "the stop was moved wider than planned",
  "big-loss": "lost more than 1.1R",
  "size-over-plan": "size bigger than planned",
  "entry-worse": "entry worse than the planned entry",
  "outside-window": "entry outside 14:30–17:00 Berlin time",
  "quick-reentry": "a new trade within 10 minutes of a loss",
  "over-max-trades": "the daily circuit breaker tripped",
  "repeat-mistake": "the same mistake 3 or more times",
  "loss-streak": "3 or more losses in a row",
};

export interface SignalTrade {
  symbol: string;
  direction: "long" | "short";
  netPnl: number;
  avgEntry: number;
  avgExit: number | null;
  quantity: number;
  realizedR: number | null;
  stopLoss: number | null;
  openedAt: string;
  followedPlan: boolean | null;
  /** best open profit in money (MFE) and the planned risk in money, when known */
  mfe?: number | null;
  riskUsd?: number | null;
  plan: {
    entry: number | null;
    stop: number | null;
    target: number | null;
    size: number | null;
  } | null;
}

/** Symptoms of one closed trade. */
export function tradeSignals(t: SignalTrade): string[] {
  const out: string[] = [];
  const sign = t.direction === "long" ? 1 : -1;
  const p = t.plan;
  if (!p) out.push("no-plan");
  if (t.followedPlan === false && t.netPnl > 0) out.push("plan-broken-win");
  if (t.followedPlan === true && t.netPnl < 0) out.push("plan-followed-loss");
  if (t.avgExit != null) {
    const moved = Math.abs(t.avgExit - t.avgEntry);
    const risk = p?.entry != null && p.stop != null ? Math.abs(p.entry - p.stop) : null;
    // costs push a break-even exit slightly off zero, so allow a tenth of the risk
    if (risk ? moved <= risk * 0.1 : moved <= t.avgEntry * 0.0002) out.push("be-exit");
    if (p?.target != null && p.entry != null && t.netPnl > 0) {
      const planned = Math.abs(p.target - p.entry);
      const got = (t.avgExit - t.avgEntry) * sign;
      if (planned > 0 && got > 0 && got < planned * 0.5) out.push("early-exit");
    }
  }
  if (p?.stop != null && t.stopLoss != null && (p.stop - t.stopLoss) * sign > 0)
    out.push("stop-moved");
  if (t.mfe != null && t.riskUsd && t.mfe >= t.riskUsd && t.netPnl <= t.riskUsd * 0.2)
    out.push("gave-back");
  if (t.realizedR != null && t.realizedR < -1.1) out.push("big-loss");
  if (p?.size != null && t.quantity > p.size) out.push("size-over-plan");
  if (p?.entry != null && (t.avgEntry - p.entry) * sign > 0) out.push("entry-worse");
  if (instrumentClass([t.symbol]) === "futures") {
    // Felix' trading window: 14:30–17:00 Berlin time
    const m = berlinMinuteOfDay(Date.parse(t.openedAt));
    if (m < 14 * 60 + 30 || m >= 17 * 60) out.push("outside-window");
  }
  return out;
}

export interface SessionTrade {
  openedAt: string;
  closedAt: string | null;
  netPnl: number;
  mistakes: string[];
}

/** Symptoms of a day or a week of trades (ascending by open). */
export function sessionSignals(trades: SessionTrade[], breakerTripped = false): string[] {
  const out: string[] = [];
  const sorted = [...trades].sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const quick = sorted.some((t, i) =>
    sorted
      .slice(0, i)
      .some(
        (prev) =>
          prev.netPnl < 0 &&
          prev.closedAt != null &&
          Date.parse(t.openedAt) >= Date.parse(prev.closedAt) &&
          Date.parse(t.openedAt) - Date.parse(prev.closedAt) <= 10 * 60_000,
      ),
  );
  if (quick) out.push("quick-reentry");
  if (breakerTripped) out.push("over-max-trades");
  const counts = new Map<string, number>();
  for (const t of trades)
    for (const m of t.mistakes) counts.set(m.toLowerCase(), (counts.get(m.toLowerCase()) ?? 0) + 1);
  if ([...counts.values()].some((c) => c >= 3)) out.push("repeat-mistake");
  let run = 0;
  for (const t of sorted) {
    run = t.netPnl < 0 ? run + 1 : 0;
    if (run >= 3) {
      out.push("loss-streak");
      break;
    }
  }
  return out;
}

/** The detected symptoms as a fact line the mentor may rely on. */
export const signalFacts = (signals: string[]) =>
  `[Signals] detected by the journal: ${
    signals.map((s) => `${s} (${SIGNAL_TEXT[s] ?? s})`).join("; ") || "none"
  }`;
