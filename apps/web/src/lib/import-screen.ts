/**
 * Decides which rows of an uploaded CSV are new for an account, before anything is written:
 *  - watermark: rows older than the latest execution a previous upload brought in are dropped,
 *    so a file that repeats earlier history only adds what came after it;
 *  - duplicate: the exact fill already exists (content hash);
 *  - manual:    a fill typed in by hand already covers it — the hand entry (with its notes) wins.
 */
export interface ScreenRow {
  side: "buy" | "sell";
  quantity: number;
  price: number;
  executedAt: string;
}
export interface ManualFill extends ScreenRow {
  id: string;
  symbol: string;
}

/** Hand-typed times are rounded to the minute and often entered a few minutes late. */
export const MANUAL_WINDOW_MS = 10 * 60_000;
/** Relative price tolerance; symbols are ignored ("NQ" typed vs "USTEC" exported). */
export const MANUAL_PRICE_TOLERANCE = 0.002;

export const matchesManual = (row: ScreenRow, manual: ManualFill) =>
  row.side === manual.side &&
  Math.abs(row.quantity - manual.quantity) < 1e-9 &&
  Math.abs(row.price - manual.price) <= Math.abs(manual.price) * MANUAL_PRICE_TOLERANCE &&
  Math.abs(Date.parse(row.executedAt) - Date.parse(manual.executedAt)) <= MANUAL_WINDOW_MS;

export function screenRows<T extends ScreenRow>(
  rows: T[],
  context: {
    watermark: string | null;
    hashes: Set<string>;
    manual: ManualFill[];
    hash: (row: T) => string;
  },
) {
  const fresh: T[] = [];
  const manualMatches: { row: T; manual: ManualFill }[] = [];
  let beforeWatermark = 0;
  let duplicates = 0;
  const unclaimed = [...context.manual];
  for (const row of rows) {
    // an exact re-upload reads as duplicates; the watermark then drops the rest of the old
    // history (at the watermark instant itself a second fill may be new, so it passes)
    if (context.hashes.has(context.hash(row))) duplicates++;
    else if (context.watermark && row.executedAt < context.watermark) beforeWatermark++;
    else {
      const i = unclaimed.findIndex((m) => matchesManual(row, m));
      if (i >= 0) manualMatches.push({ row, manual: unclaimed.splice(i, 1)[0]! });
      else fresh.push(row);
    }
  }
  return { fresh, beforeWatermark, duplicates, manualMatches };
}
