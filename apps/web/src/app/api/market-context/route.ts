import { readFilters, type AnnotatedTrade } from "@cronix/journal-core";
import { handler, ok } from "@/server/api";
import { tradeContexts, type TradeContext } from "@/server/trade-context";
import { queryTrades } from "@/server/trades-query";
import { nyMinuteOfDay } from "@/lib/trainer-sessions";

/** The session a trade opened in, New York time. */
function sessionOf(openedAt: string) {
  const m = nyMinuteOfDay(Date.parse(openedAt));
  if (m >= 20 * 60) return "Asia (20–24 NY)";
  if (m >= 2 * 60 && m < 5 * 60) return "London (02–05 NY)";
  if (m >= 9 * 60 + 30 && m < 11 * 60) return "NY AM (09:30–11 NY)";
  if (m >= 13 * 60 + 30 && m < 16 * 60) return "NY PM (13:30–16 NY)";
  return "Outside the windows";
}

export interface ContextBucket {
  key: string;
  trades: number;
  weeks: number;
  winRate: number | null;
  netPnl: number;
}

function buckets(
  trades: AnnotatedTrade[],
  contexts: Map<string, TradeContext>,
  keysOf: (c: TradeContext, t: AnnotatedTrade) => (string | null | undefined)[],
): ContextBucket[] {
  const groups = new Map<string, AnnotatedTrade[]>();
  for (const t of trades) {
    const c = contexts.get(t.key);
    if (!c || t.status === "open") continue;
    for (const k of keysOf(c, t)) if (k) groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  return [...groups]
    .map(([key, g]) => ({
      key,
      trades: g.length,
      weeks: new Set(g.map((t) => contexts.get(t.key)!.week)).size,
      winRate: g.filter((t) => t.status === "win").length / g.length,
      netPnl: g.reduce((s, t) => s + t.netPnl, 0),
    }))
    .sort((a, b) => b.trades - a.trades);
}

/** GET /api/market-context?<filters> -> results by market phase, own read, week type and month. */
export const GET = handler(async (request: Request) => {
  const { rows, trades } = queryTrades(readFilters(new URL(request.url).searchParams));
  const contexts = await tradeContexts(
    rows.map((r) => ({
      key: r.key,
      symbol: r.symbol,
      openedAt: r.openedAt,
      marketPhase: r.marketPhase,
    })),
  );
  return ok({
    session: buckets(trades, contexts, (_, t) => [sessionOf(t.openedAt)]),
    trend: buckets(trades, contexts, (c) => [c.phase?.trend]),
    volatility: buckets(trades, contexts, (c) => [c.phase?.volatility]),
    read: buckets(trades, contexts, (c) => [c.read]),
    weekType: buckets(trades, contexts, (c) => c.weekTypes ?? []),
    month: buckets(trades, contexts, (c) => [c.phase?.month]),
  });
});
