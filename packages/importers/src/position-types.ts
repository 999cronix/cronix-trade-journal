/** One open position as read from a file. `quantity` is absolute; `marketValue` is signed (short < 0). */
export interface ImportedPosition {
  symbol: string;
  assetClass: string;
  side: "long" | "short";
  quantity: number;
  avgCost: number | null;
  markPrice: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  currency: string;
}

export interface ParsedPositions {
  source: "ibkr" | "table";
  positions: ImportedPosition[];
  skippedRows: number;
  warnings: string[];
  errors?: string[];
}

/** A cell that a spreadsheet would run as a formula, or any symbol that is not a plain ticker. */
export const isSafeSymbol = (symbol: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9._:/ -]{0,39}$/.test(symbol);

export const finiteOrNull = (value: number): number | null =>
  Number.isFinite(value) ? value : null;
