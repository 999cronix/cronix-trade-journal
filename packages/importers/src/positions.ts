import { headerKey, parseCsv, toRecords, pick, type Row } from "./csv";
import { parseMoney } from "./numbers";
import { parseIbkrOpenPositions } from "./formats/ibkr";
import {
  finiteOrNull,
  isSafeSymbol,
  type ImportedPosition,
  type ParsedPositions,
} from "./position-types";

export type { ImportedPosition, ParsedPositions };

const ALIASES = {
  symbol: ["symbol", "ticker", "instrument", "asset", "contract", "wertpapier"],
  quantity: ["quantity", "qty", "shares", "position", "size", "amount", "menge", "anzahl"],
  avgCost: [
    "avgcost",
    "averagecost",
    "costprice",
    "avgprice",
    "averageprice",
    "entryprice",
    "entry",
    "einstand",
    "einstandspreis",
    "kaufkurs",
  ],
  markPrice: [
    "lastprice",
    "markprice",
    "closeprice",
    "marketprice",
    "price",
    "last",
    "mark",
    "kurs",
    "aktuellerkurs",
  ],
  marketValue: ["marketvalue", "value", "wert", "marktwert"],
  unrealizedPnl: [
    "unrealizedpl",
    "unrealizedpnl",
    "unrealized",
    "pnl",
    "pl",
    "gewinn",
    "gewinnverlust",
  ],
  currency: ["currency", "ccy", "waehrung", "wahrung"],
  assetClass: ["assetclass", "assetcategory", "type", "kategorie"],
} as const;

const money = (row: Row, aliases: readonly string[]) =>
  finiteOrNull(parseMoney(pick(row, [...aliases])));

/** Any pasted or exported table (Sheets, Excel, CSV/TSV) with auto-mapped columns. */
function parseTable(content: string): ParsedPositions {
  const rows = parseCsv(content);
  const keys = (rows[0] ?? []).map(headerKey);
  const has = (aliases: readonly string[]) => aliases.some((a) => keys.includes(a));
  if (!has(ALIASES.symbol) || !has(ALIASES.quantity))
    return {
      source: "table",
      positions: [],
      skippedRows: 0,
      warnings: [],
      errors: [
        "Could not find a symbol and quantity column. Add a header row such as Symbol, Quantity, Avg Cost.",
      ],
    };
  const positions: ImportedPosition[] = [];
  let skippedRows = 0;
  for (const row of toRecords(rows)) {
    const symbol = (pick(row, [...ALIASES.symbol]) ?? "").toUpperCase();
    const signed = parseMoney(pick(row, [...ALIASES.quantity]));
    if (!isSafeSymbol(symbol) || !Number.isFinite(signed) || signed === 0) {
      skippedRows++;
      continue;
    }
    const quantity = Math.abs(signed);
    const avgCost = money(row, ALIASES.avgCost);
    const markPrice = money(row, ALIASES.markPrice);
    const marketValue =
      money(row, ALIASES.marketValue) ?? (markPrice === null ? null : markPrice * signed);
    const unrealizedPnl =
      money(row, ALIASES.unrealizedPnl) ??
      (avgCost !== null && markPrice !== null ? (markPrice - avgCost) * signed : null);
    positions.push({
      symbol,
      assetClass: (pick(row, [...ALIASES.assetClass]) ?? "").toLowerCase().slice(0, 30),
      side: signed < 0 ? "short" : "long",
      quantity,
      avgCost,
      markPrice,
      marketValue,
      unrealizedPnl,
      currency: (pick(row, [...ALIASES.currency]) ?? "").toUpperCase().slice(0, 8),
    });
  }
  return { source: "table", positions, skippedRows, warnings: [] };
}

/** Local file or pasted text only; nothing here touches the network. */
export function parsePositions(content: string): ParsedPositions {
  if (/^"?Open Positions"?,"?Header"?/m.test(content)) return parseIbkrOpenPositions(content);
  return parseTable(content);
}
