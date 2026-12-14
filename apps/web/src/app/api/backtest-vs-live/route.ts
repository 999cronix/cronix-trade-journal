import { readFilters, tradeR } from "@cronix/journal-core";
import { backtestTrades, db } from "@/db";
import { handler, ok } from "@/server/api";
import "@/server/backtest"; // creates the backtest tables on a connection opened before them
import { queryTrades } from "@/server/trades-query";
import { compareBacktestLive } from "@/lib/backtest-vs-live";

/** GET /api/backtest-vs-live?<filters> -> backtest trades vs the filtered live trades, in R. */
export const GET = handler((request: Request) => {
  const { trades } = queryTrades(readFilters(new URL(request.url).searchParams));
  const live = trades
    .filter((t) => t.status !== "open")
    .map((t) => ({ direction: t.direction, pnl: t.netPnl, r: tradeR(t) }));
  const backtest = db
    .select({ direction: backtestTrades.direction, pnl: backtestTrades.pnl, r: backtestTrades.r })
    .from(backtestTrades)
    .all()
    .map((t) => ({
      direction: t.direction === "LONG" ? ("long" as const) : ("short" as const),
      pnl: t.pnl,
      r: t.r,
    }));
  return ok(compareBacktestLive(backtest, live));
});
