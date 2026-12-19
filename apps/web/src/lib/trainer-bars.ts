export interface Bar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  [key: string]: unknown; // matches klinecharts' KLineData
}

// Bucket size in ms for each supported timeframe. Crypto base data is 5m,
// index base data is 1m — so the sub-5m keys only apply to indices. 30s needs a *-s30.csv.
export const TF_MS: Record<string, number> = {
  "30s": 30_000,
  "1m": 60_000,
  "2m": 120_000,
  "3m": 180_000,
  "4m": 240_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

// klinecharts period for a timeframe key.
export const TF_PERIOD: Record<
  string,
  { type: "second" | "minute" | "hour" | "day"; span: number }
> = {
  "30s": { type: "second", span: 30 },
  "1m": { type: "minute", span: 1 },
  "2m": { type: "minute", span: 2 },
  "3m": { type: "minute", span: 3 },
  "4m": { type: "minute", span: 4 },
  "5m": { type: "minute", span: 5 },
  "15m": { type: "minute", span: 15 },
  "30m": { type: "minute", span: 30 },
  "1h": { type: "hour", span: 1 },
  "4h": { type: "hour", span: 4 },
  "1d": { type: "day", span: 1 },
};

// Roll base bars up to a coarser timeframe. Buckets align to the UTC epoch grid.
// `baseMs` is the source interval (300_000 for crypto 5m, 60_000 for index 1m);
// timeframes at or below it are returned untouched.
export function aggregate(bars: Bar[], tf: string, baseMs = TF_MS["5m"]!): Bar[] {
  const bucket = TF_MS[tf];
  if (!bucket || bucket <= baseMs) return bars;
  const out: Bar[] = [];
  let cur: Bar | null = null;
  for (const b of bars) {
    const t = Math.floor(b.timestamp / bucket) * bucket;
    if (!cur || cur.timestamp !== t) {
      if (cur) out.push(cur);
      cur = {
        timestamp: t,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Multi-timeframe second chart (BT-80/BT-89): the raw bars up to and including the replay
 * cursor, rolled up to `tf`. The running higher-timeframe candle is therefore only partially
 * built — nothing after the cursor can leak into its high, low or close.
 */
export function aggregateUpTo(
  bars: Bar[],
  cursor: number,
  tf: string,
  baseMs = TF_MS["5m"]!,
): Bar[] {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.timestamp <= cursor) lo = mid + 1;
    else hi = mid;
  }
  return aggregate(bars.slice(0, lo), tf, baseMs);
}

const MTF_CHOICES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"];

/** Second-chart timeframes that make sense next to a main chart on `tf`: strictly larger ones. */
export function timeframesAbove(tf: string): string[] {
  const main = TF_MS[tf] ?? 0;
  return MTF_CHOICES.filter((t) => TF_MS[t]! > main);
}

/** BT-89: true when no bar of the (time-sorted) chart data lies after the replay cursor. */
export function chartWithinCursor(bars: Bar[], cursor: number): boolean {
  const last = bars[bars.length - 1];
  return !last || last.timestamp <= cursor;
}

// A replay window is 1m data; with a *-s30.csv its newest part (from `fineFrom` on) is 30s
// candles instead. `fineFrom` = null means plain 1m data.

/** How long the raw candle starting at `timestamp` lasts. */
export const barDuration = (timestamp: number, fineFrom: number | null) =>
  fineFrom !== null && timestamp >= fineFrom ? 30_000 : 60_000;

/** How many raw candles have closed by `headEnd` — the only ones allowed on screen (BT-89). */
export function revealedCount(bars: Bar[], headEnd: number, fineFrom: number | null): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const t = bars[mid]!.timestamp;
    if (t + barDuration(t, fineFrom) <= headEnd) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Raw candles per replay step: one chart candle, or one minute with the 1m step switched on. */
export const barsPerStep = (tf: string, oneMinute: boolean, baseMs: number) =>
  Math.max(1, Math.round((oneMinute ? 60_000 : TF_MS[tf] || baseMs) / baseMs));

/** Revealed raw candles as the chart shows them. The 30s chart never draws 1m candles. */
export function chartBars(bars: Bar[], tf: string, fineFrom: number | null): Bar[] {
  if (tf === "30s") return fineFrom === null ? [] : bars.filter((b) => b.timestamp >= fineFrom);
  return aggregate(bars, tf, fineFrom === null ? 60_000 : 30_000);
}
