/** Pure data for the backtest session charts: R histogram bins. */
export interface RBin {
  /** lower edge in R (inclusive) */
  from: number;
  /** upper edge in R (exclusive) */
  to: number;
  count: number;
  label: string;
}

/** Buckets of `width` R, aligned to multiples of `width`, covering every trade; empty buckets in between stay. */
export function rHistogram(rs: number[], width = 0.5): RBin[] {
  const values = rs.filter((r) => Number.isFinite(r));
  if (!values.length || width <= 0) return [];
  const first = Math.floor(Math.min(...values) / width);
  const last = Math.floor(Math.max(...values) / width);
  const bins: RBin[] = [];
  for (let i = first; i <= last; i++) {
    const from = +(i * width).toFixed(6);
    const to = +((i + 1) * width).toFixed(6);
    bins.push({ from, to, count: 0, label: `${from > 0 ? "+" : ""}${from}R` });
  }
  for (const r of values) {
    const bin = bins[Math.floor(r / width) - first];
    if (bin) bin.count++;
  }
  return bins;
}
