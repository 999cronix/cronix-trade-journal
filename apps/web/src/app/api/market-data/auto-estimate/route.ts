import { handler, ok } from "@/server/api";
import { autoEstimate } from "@/server/auto-excursions";
import { queryTrades } from "@/server/trades-query";

/**
 * POST /api/market-data/auto-estimate -> MAE/MFE for every closed trade that has none yet,
 * from local data (index futures, gold) or Binance (crypto). Trades without data are skipped.
 */
export const POST = handler(async () => {
  const { rows } = queryTrades({});
  let estimated = 0;
  let skipped = 0;
  for (const row of rows.filter((r) => r.closedAt)) {
    if (await autoEstimate(row)) estimated++;
    else skipped++;
  }
  return ok({ estimated, skipped });
});
