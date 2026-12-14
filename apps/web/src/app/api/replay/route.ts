import { bad, handler, ok } from "@/server/api";
import { dropClosedMarketBars } from "@/lib/replay-clean";
import { isReplaySymbol, readReplayBars, replayRange } from "@/server/replay-data";

const DAY = 86_400_000;

/**
 * GET /api/replay?symbol=US100|US500|XAUUSD            -> the available date range
 * GET /api/replay?symbol=…&to=<ms>&days=<1-90>  -> 1-minute candles in [to - days, to]
 */
export const GET = handler((request: Request) => {
  const query = new URL(request.url).searchParams;
  const symbol = (query.get("symbol") ?? "").toUpperCase();
  if (!isReplaySymbol(symbol))
    return bad("Choose US100 (Nasdaq 100), US500 (S&P 500) or XAUUSD (gold).");
  if (!query.has("to")) {
    const range = replayRange(symbol);
    return range ? ok({ symbol, ...range }) : bad("No replay data found for this instrument.", 404);
  }
  const to = Number(query.get("to"));
  const days = Math.min(Math.max(Number(query.get("days") ?? 12), 1), 90);
  if (!Number.isFinite(to) || !Number.isFinite(days)) return bad("Enter a valid time range.");
  const bars = readReplayBars(symbol, to - days * DAY, to);
  return bars
    ? ok({ ok: true, symbol, interval: "1m", bars: dropClosedMarketBars(bars) })
    : bad("No replay data found for this instrument.", 404);
});
