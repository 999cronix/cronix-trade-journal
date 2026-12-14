import { estimateExcursions } from "@/lib/excursions";
import { instrumentClass } from "@/lib/kb";
import type { ExcursionEstimate, MarketHistory } from "@/lib/market-data";
import { listExecutions } from "./executions";
import { estimateFingerprint, saveEstimate, savedEstimates } from "./market-data/estimates";
import { binance } from "./market-data/public-crypto";
import { replaySymbolFor } from "./market-phase";
import { readReplayBars } from "./replay-data";
import { rowToTrade, type TradeRow } from "./trades-query";

/**
 * Dollars per point implied by a closed trade's own result: gross P&L over the price move times
 * the size (e.g. 10 points × 5 units = 50 → 1). Only a clean ratio counts, never a guess.
 */
export function impliedMultiplier(t: {
  grossPnl: number;
  avgEntry: number;
  avgExit?: number | null;
  quantity: number;
}): number | undefined {
  if (t.avgExit == null || !t.quantity) return undefined;
  const move = Math.abs(t.avgExit - t.avgEntry) * t.quantity;
  if (!(move > 0) || !t.grossPnl) return undefined;
  const ratio = Math.abs(t.grossPnl) / move;
  const clean = [0.01, 0.1, 1, 2, 5, 10, 20, 50, 100].find((m) => Math.abs(ratio / m - 1) < 0.02);
  return clean;
}

/**
 * MAE / MFE without asking: index futures and gold from the local 1-minute files, crypto from
 * Binance's free 1-minute candles. The estimate is saved like one the trader loaded on the trade
 * page; the price check in estimateExcursions still refuses candles that don't match the fills.
 */
export async function autoEstimate(row: TradeRow): Promise<ExcursionEstimate | null> {
  const trade = rowToTrade(row);
  const saved = savedEstimates([trade]).get(trade.key);
  if (saved) return saved.estimate;
  if (!row.closedAt) return null;
  const from = Date.parse(row.openedAt);
  const to = Date.parse(row.closedAt);
  const replay = replaySymbolFor(row.symbol);
  let history: MarketHistory | null = null;
  if (replay) {
    const bars = readReplayBars(replay, from - 60_000, to + 60_000);
    if (bars?.length)
      history = {
        provider: "local",
        symbol: replay,
        resolution: "1m",
        bars: bars.map(([time, open, high, low, close, volume]) => ({
          time,
          open,
          high,
          low,
          close,
          volume,
        })),
        fetchedAt: new Date().toISOString(),
        truncated: false,
        warnings: ["Local Dukascopy bid prices; they can differ slightly from your broker's."],
      };
  } else if (instrumentClass([row.symbol]) === "crypto") {
    const pair = row.symbol
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .replace(/PERP$/, "");
    try {
      history = await binance.history({ symbol: pair, resolution: "1m", from, to }, "");
    } catch {
      history = null; // not listed on Binance spot, or offline
    }
  }
  if (!history) return null;
  const estimate = estimateExcursions(
    { ...trade, contractMultiplier: trade.contractMultiplier ?? impliedMultiplier(trade) },
    listExecutions(row.accountId, trade.executionIds),
    history,
    true,
  );
  if (estimate.mae === null || estimate.mfe === null) return null;
  saveEstimate(trade, { ...history, estimate }, estimateFingerprint(trade));
  return estimate;
}
