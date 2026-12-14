/**
 * The Dukascopy feed pads closed markets (daily break, weekend) with flat 1-minute candles
 * (open = high = low = close). Drawn as candles they leave blank stretches, so the price after a
 * market opening appears far to the right. Runs of `minRun` or more such candles are dropped, which
 * puts the first real candle directly next to the last one and shows an opening gap as a plain
 * price jump. Bars are `[time, open, high, low, close, volume]`.
 */
export const dropClosedMarketBars = (bars: number[][], minRun = 5): number[][] => {
  const out: number[][] = [];
  let run: number[][] = [];
  const flush = () => {
    if (run.length < minRun) out.push(...run);
    run = [];
  };
  for (const bar of bars) {
    if (bar[1] === bar[2] && bar[2] === bar[3] && bar[3] === bar[4]) run.push(bar);
    else {
      flush();
      out.push(bar);
    }
  }
  flush();
  return out;
};
