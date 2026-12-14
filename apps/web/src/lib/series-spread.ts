/** WB-28: 15 equity curves of the same edge. An illustration of spread, never a forecast. */
import { tradeR, type AnnotatedTrade } from "@cronix/journal-core";

export const SERIES_RUNS = 15;
export const SERIES_MIN_TRADES = 20;
export const SERIES_MAX_TRADES = 500;
const SEED = 20260101;

export interface SeriesParams {
  winRate: number;
  avgWinR: number;
  avgLossR: number;
  /** risk per trade in percent of equity */
  riskPct: number;
  trades: number;
}

/** Small seeded generator, so the same inputs always draw the same curves. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const median = (sorted: number[]) => {
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)]! + sorted[Math.ceil(mid)]!) / 2;
};

/** Curve = product of (1 + risk x R); each point is a multiple of the start equity (1). */
export function simulateSpread(p: SeriesParams) {
  const n = Math.min(SERIES_MAX_TRADES, Math.max(SERIES_MIN_TRADES, Math.round(p.trades)));
  const risk = p.riskPct / 100;
  const curves = Array.from({ length: SERIES_RUNS }, (_, run) => {
    const random = mulberry32(SEED + run);
    const curve = [1];
    for (let i = 0; i < n; i++) {
      const r = random() < p.winRate ? p.avgWinR : -p.avgLossR;
      curve.push(curve[i]! * (1 + risk * r));
    }
    return curve;
  });
  const ends = curves.map((c) => (c[c.length - 1]! - 1) * 100).sort((a, b) => a - b);
  return {
    curves,
    summary: { min: ends[0]!, median: median(ends), max: ends[ends.length - 1]! },
  };
}

export const isTracking = (count: number) => count < SERIES_MIN_TRADES;

/** The own trades behind the pre-filled inputs: win rate and average R of winners and losers. */
export function seriesInputs(trades: AnnotatedTrade[]) {
  const rs = trades
    .filter((t) => t.status !== "open")
    .flatMap((t) => {
      const r = tradeR(t);
      return r === null ? [] : [r];
    });
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r < 0);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    count: rs.length,
    winRate: rs.length ? wins.length / rs.length : null,
    avgWinR: mean(wins),
    avgLossR: (() => {
      const m = mean(losses);
      return m === null ? null : Math.abs(m);
    })(),
  };
}
