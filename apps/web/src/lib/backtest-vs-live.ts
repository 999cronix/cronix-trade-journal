/**
 * Does the edge found in the backtester survive live trading? Both sides are compared in R
 * (position sizes differ), split by direction. Deterministic: no AI needed to count.
 */
export interface ComparableTrade {
  direction: "long" | "short";
  pnl: number;
  /** null when a live trade has no recorded stop */
  r: number | null;
}

/** Below this many live trades a comparison is noise. */
export const MIN_LIVE_TRADES = 20;

export function sideStats(ts: ComparableTrade[]) {
  const withR = ts.filter((t) => t.r !== null);
  const profit = ts.reduce((s, t) => s + Math.max(0, t.pnl), 0);
  const loss = ts.reduce((s, t) => s - Math.min(0, t.pnl), 0);
  return {
    trades: ts.length,
    winRate: ts.length ? ts.filter((t) => t.pnl > 0).length / ts.length : null,
    avgR: withR.length ? withR.reduce((s, t) => s + t.r!, 0) / withR.length : null,
    withR: withR.length,
    profitFactor: loss ? profit / loss : null,
  };
}

export function compareBacktestLive(backtest: ComparableTrade[], live: ComparableTrade[]) {
  const split = (ts: ComparableTrade[]) => ({
    all: sideStats(ts),
    long: sideStats(ts.filter((t) => t.direction === "long")),
    short: sideStats(ts.filter((t) => t.direction === "short")),
  });
  const bt = split(backtest);
  const lv = split(live);
  let verdict: { kind: "too-few" | "holds" | "weaker" | "no-backtest"; text: string };
  if (!backtest.length) verdict = { kind: "no-backtest", text: "No backtest trades yet." };
  else if (bt.all.avgR === null || bt.all.avgR <= 0)
    verdict = {
      kind: "no-backtest",
      text: "The backtest shows no positive edge yet, so there is nothing to confirm live.",
    };
  else if (lv.all.withR < MIN_LIVE_TRADES)
    verdict = {
      kind: "too-few",
      text: `Too few live trades with a stop to judge (${lv.all.withR}/${MIN_LIVE_TRADES}).`,
    };
  else if (bt.all.avgR !== null && lv.all.avgR !== null && lv.all.avgR >= bt.all.avgR * 0.8)
    verdict = { kind: "holds", text: "The backtest edge holds live (at least 80% of its R)." };
  else
    verdict = {
      kind: "weaker",
      text: "Live results trail the backtest: compare execution (entries, stops, skipped trades).",
    };
  return { backtest: bt, live: lv, verdict };
}
