/** Wilder's RSI. `null` until enough closes exist. */
export const rsi = (closes: readonly number[], period = 14): (number | null)[] => {
  const out: (number | null)[] = closes.map(() => null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i]! - closes[i - 1]!;
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const value = () =>
    avgGain === 0 && avgLoss === 0 ? 50 : avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  out[period] = value();
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i]! - closes[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
    out[i] = value();
  }
  return out;
};

/** EMA seeded with the SMA of the first `period` defined values; leading nulls are skipped. */
export const ema = (values: readonly (number | null)[], period: number): (number | null)[] => {
  const out: (number | null)[] = values.map(() => null);
  const first = values.findIndex((v) => v !== null);
  if (first < 0 || values.length - first < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = first; i < first + period; i++) prev += values[i]!;
  prev /= period;
  out[first + period - 1] = prev;
  for (let i = first + period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
};

/** MACD histogram (macd line minus signal line). */
export const macdHistogram = (
  closes: readonly number[],
  fast = 12,
  slow = 26,
  signal = 9,
): (number | null)[] => {
  const fastEma = ema(closes, fast);
  const slowEma = ema(closes, slow);
  const line = closes.map((_, i) =>
    fastEma[i] === null || slowEma[i] === null ? null : fastEma[i]! - slowEma[i]!,
  );
  const signalLine = ema(line, signal);
  return line.map((v, i) => (v === null || signalLine[i] === null ? null : v - signalLine[i]!));
};
