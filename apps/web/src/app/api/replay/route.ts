import { bad, handler, ok } from "@/server/api";
import { dropClosedMarketBars } from "@/lib/replay-clean";
import { isReplaySymbol, readReplayWindow, replayRange } from "@/server/replay-data";

const DAY = 86_400_000;

/**
 * GET /api/replay?symbol=US100|US500|XAUUSD            -> the available date range
 * GET /api/replay?symbol=…&to=<ms>&days=<1-90>  -> 1-minute candles in [to - days, to]
 *     &head=<ms>  -> with a *-s30.csv covering the head: 30s candles from `fineFrom` on
 */
export const GET = handler((request: Request) => {
  const query = new URL(request.url).searchParams;
  const symbol = (query.get("symbol") ?? "").toUpperCase();
  if (!isReplaySymbol(symbol))
    return bad("Choose US100 (Nasdaq 100), US500 (S&P 500) or XAUUSD (gold).");
  if (!query.has("to")) {
    const range = replayRange(symbol);
    const has30s = replayRange(symbol, "s30") !== null;
    return range
      ? ok({ symbol, ...range, has30s })
      : bad("No replay data found for this instrument.", 404);
  }
  const to = Number(query.get("to"));
  const days = Math.min(Math.max(Number(query.get("days") ?? 12), 1), 90);
  if (!Number.isFinite(to) || !Number.isFinite(days)) return bad("Enter a valid time range.");
  const head = query.has("head") ? Number(query.get("head")) : NaN;
  const data = readReplayWindow(symbol, to - days * DAY, to, head);
  if (!data) return bad("No replay data found for this instrument.", 404);
  const { coarse, fine, fineFrom, has30s } = data;
  // tick-built 30s files have no filler candles, so only the 1m part is cleaned of them
  const bars = dropClosedMarketBars(coarse).concat(fine);
  return ok({ ok: true, symbol, interval: "1m", bars, fineFrom, has30s });
});
