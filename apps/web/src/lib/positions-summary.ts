export interface SummaryRow {
  symbol: string;
  quantity: number;
  marketValue: number | null;
  unrealizedPnl: number | null;
  currency: string;
}

/** One position above this share of the book is called out as a cluster. */
export const CONCENTRATION_PCT = 25;

/**
 * Weight = |market value| / sum of |market values|. Rows in different currencies cannot be added
 * without rates, so then no weight is shown at all.
 */
export function summarizePositions(rows: SummaryRow[]) {
  const currencies = new Set(rows.filter((r) => r.currency).map((r) => r.currency));
  const mixedCurrency = currencies.size > 1;
  const gross = rows.reduce((sum, r) => sum + Math.abs(r.marketValue ?? 0), 0);
  const weights = rows.map((r) =>
    mixedCurrency || r.marketValue === null || gross === 0
      ? null
      : (Math.abs(r.marketValue) / gross) * 100,
  );
  const known = (v: number | null): v is number => v !== null;
  const sum = (values: (number | null)[]) =>
    values.some(known) ? values.filter(known).reduce((a, b) => a + b, 0) : null;
  return {
    weights,
    mixedCurrency,
    totalMarketValue: mixedCurrency ? null : sum(rows.map((r) => r.marketValue)),
    totalUnrealizedPnl: mixedCurrency ? null : sum(rows.map((r) => r.unrealizedPnl)),
    concentration: rows
      .map((r, i) => ({ symbol: r.symbol, weightPct: weights[i] }))
      .filter(
        (r): r is { symbol: string; weightPct: number } => (r.weightPct ?? 0) > CONCENTRATION_PCT,
      ),
  };
}

export interface PositionChange {
  symbol: string;
  status: "new" | "closed" | "changed";
  quantityDelta: number;
}

/** Signed quantity per symbol is not stored, so a changed size is compared on the absolute quantity. */
export function compareSnapshots(
  current: Pick<SummaryRow, "symbol" | "quantity">[],
  previous: Pick<SummaryRow, "symbol" | "quantity">[],
): PositionChange[] {
  const before = new Map(previous.map((r) => [r.symbol, r.quantity]));
  const now = new Map(current.map((r) => [r.symbol, r.quantity]));
  const changes: PositionChange[] = [];
  for (const [symbol, quantity] of now) {
    const old = before.get(symbol);
    if (old === undefined) changes.push({ symbol, status: "new", quantityDelta: quantity });
    else if (old !== quantity)
      changes.push({ symbol, status: "changed", quantityDelta: quantity - old });
  }
  for (const [symbol, quantity] of before)
    if (!now.has(symbol)) changes.push({ symbol, status: "closed", quantityDelta: -quantity });
  return changes;
}
