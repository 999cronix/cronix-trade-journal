/**
 * The market phase a trade was taken in, from daily candles before the trade's day (never the
 * day itself, so nothing is known that wasn't known then): trend or range on the daily chart,
 * how volatile the market was against its last year, and the month and weekday.
 */

export interface DailyBar {
  /** session day, days since 1970-01-01 */
  day: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type Trend = "Trend up" | "Trend down" | "Range";
export type Volatility = "Low vol" | "Normal vol" | "High vol";

export interface MarketPhase {
  trend: Trend;
  volatility: Volatility;
  month: string;
  weekday: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY = 86_400_000;

/** 1-minute candles to session days: a new day starts at 18:00 New York (futures open). */
export function toDaily(
  bars: { time: number; open: number; high: number; low: number; close: number }[],
  nyOffset: (t: number) => number,
): DailyBar[] {
  const out: DailyBar[] = [];
  for (const b of bars) {
    const day = Math.floor((b.time + nyOffset(b.time) + 6 * 3_600_000) / DAY);
    const last = out[out.length - 1];
    if (last?.day === day) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
    } else out.push({ day, open: b.open, high: b.high, low: b.low, close: b.close });
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Average true range of the 14 days ending at index i. */
function atr(bars: DailyBar[], i: number) {
  const tr: number[] = [];
  for (let j = i - 13; j <= i; j++) {
    const b = bars[j]!;
    const prev = bars[j - 1]?.close ?? b.open;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev)));
  }
  return mean(tr);
}

/**
 * Phase for a trade on `day`: close vs its 20-day average and that average's 5-day slope give
 * the trend; today's 14-day ATR ranked against the ATRs of the year before gives volatility.
 * Null when fewer than 60 earlier days are known.
 */
export function marketPhase(daily: DailyBar[], day: number): MarketPhase | null {
  const before = daily.filter((b) => b.day < day);
  const n = before.length;
  if (n < 60) return null;
  const closes = before.map((b) => b.close);
  const sma = (end: number) => mean(closes.slice(end - 20, end));
  const now = sma(n);
  const slope = now - sma(n - 5);
  const last = closes[n - 1]!;
  const trend: Trend =
    last > now && slope > 0 ? "Trend up" : last < now && slope < 0 ? "Trend down" : "Range";

  const current = atr(before, n - 1);
  const history: number[] = [];
  for (let i = Math.max(14, n - 250); i < n - 1; i++) history.push(atr(before, i));
  const rank = history.filter((a) => a < current).length / history.length;
  const volatility: Volatility =
    rank < 1 / 3 ? "Low vol" : rank > 2 / 3 ? "High vol" : "Normal vol";

  const date = new Date(day * DAY);
  return {
    trend,
    volatility,
    month: MONTHS[date.getUTCMonth()]!,
    weekday: WEEKDAYS[date.getUTCDay()]!,
  };
}
