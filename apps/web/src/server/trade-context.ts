import type { AnnotatedTrade } from "@cronix/journal-core";
import type { MarketPhase } from "@/lib/market-phase";
import { phaseFor, phaseText } from "./market-phase";
import { storedWeeks, tradeWeek } from "./news-weeks";

/**
 * The market a trade was taken in (computed phase, the trader's own read, the week type) and
 * his record in the same kind of market, so the mentor compares like with like and says how
 * many trades and weeks stand behind each number.
 */
export interface TradeContext {
  phase: MarketPhase | null;
  read: string | null;
  week: string;
  weekTypes: string[] | null;
}

export async function tradeContexts(
  trades: { key: string; symbol: string; openedAt: string; marketPhase?: string | null }[],
): Promise<Map<string, TradeContext>> {
  const weeks = storedWeeks();
  const out = new Map<string, TradeContext>();
  for (const t of trades) {
    const week = tradeWeek(t.openedAt);
    out.set(t.key, {
      phase: await phaseFor(t.symbol, t.openedAt),
      read: t.marketPhase ?? null,
      week,
      weekTypes: weeks.get(week)?.types ?? null,
    });
  }
  return out;
}

export const contextFact = (c: TradeContext | undefined) =>
  `[Market] phase (journal): ${phaseText(c?.phase ?? null)} | his read: ${c?.read ?? "not recorded"} | week: ${c?.weekTypes ? c.weekTypes.join(" · ") : "not seen by the journal"}`;

function line(label: string, group: AnnotatedTrade[], weeks?: number) {
  const closed = group.filter((t) => t.status !== "open");
  const wins = closed.filter((t) => t.status === "win").length;
  const net = closed.reduce((s, t) => s + t.netPnl, 0);
  const rate = closed.length ? `${Math.round((wins / closed.length) * 100)}%` : "n/a";
  return `${label}: ${closed.length} trades${weeks != null ? ` over ${weeks} weeks` : ""}, win rate ${rate}, net ${net.toFixed(2)}${closed.length < 20 ? " (under 20 trades: tracking, not proven)" : ""}`;
}

/** His record in the same trend, volatility, own read and week type as `current`. */
export function contextRecord(
  all: AnnotatedTrade[],
  contexts: Map<string, TradeContext>,
  current: TradeContext,
): string[] {
  const out: string[] = [];
  const same = (
    pick: (c: TradeContext) => string | null | undefined,
    value: string | null | undefined,
  ) =>
    value ? all.filter((t) => pick(contexts.get(t.key) ?? ({} as TradeContext)) === value) : [];
  if (current.phase) {
    out.push(
      line(
        `Trend "${current.phase.trend}"`,
        same((c) => c.phase?.trend, current.phase.trend),
      ),
    );
    out.push(
      line(
        `Volatility "${current.phase.volatility}"`,
        same((c) => c.phase?.volatility, current.phase.volatility),
      ),
    );
  }
  if (current.read)
    out.push(
      line(
        `His read "${current.read}"`,
        same((c) => c.read, current.read),
      ),
    );
  for (const type of current.weekTypes ?? []) {
    const group = all.filter((t) => contexts.get(t.key)?.weekTypes?.includes(type));
    const weeks = new Set(group.map((t) => contexts.get(t.key)!.week)).size;
    out.push(line(`Week type "${type}"`, group, weeks));
  }
  return out;
}
