import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import { matchesFilters, type AnalysisFilters, type AnnotatedTrade } from "@cronix/journal-core";
import { getTimeZone, getMultipliers, getJournalDefaults } from "./settings";
import { db, trades } from "@/db";

export type TradeFilters = AnalysisFilters & { accountIds?: string[] };

export type TradeRow = typeof trades.$inferSelect;

const parseJsonArray = (value: string | null): string[] => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};

const context = () => ({ multipliers: getMultipliers(), defaults: getJournalDefaults() });
export const rowToTrade = (row: TradeRow, config = context()): AnnotatedTrade => {
  const multiplier = config.multipliers[row.symbol];
  const defaults = config.defaults;
  const missingMultiplier =
    multiplier == null && ["futures", "option", "forex", "cfd"].includes(row.assetClass ?? "");
  const notional = missingMultiplier
    ? 0
    : Math.abs(row.avgEntry * row.quantity * (multiplier ?? 1));
  const tolerance =
    defaults.breakevenMode === "percent"
      ? (notional * defaults.breakeven) / 100
      : defaults.breakeven;
  const status =
    row.status === "open"
      ? "open"
      : Math.abs(row.netPnl) <= Math.max(1e-9, tolerance)
        ? "breakeven"
        : row.netPnl > 0
          ? "win"
          : "loss";
  return {
    key: row.key,
    accountId: row.accountId,
    symbol: row.symbol,
    assetClass: (row.assetClass ?? undefined) as AnnotatedTrade["assetClass"],
    direction: row.direction,
    status,
    contractMultiplier: multiplier,
    openedAt: row.openedAt,
    closedAt: row.closedAt ?? undefined,
    quantity: row.quantity,
    openQuantity: row.openQuantity,
    avgEntry: row.avgEntry,
    avgExit: row.avgExit ?? undefined,
    grossPnl: row.grossPnl,
    fees: row.fees,
    netPnl: row.netPnl,
    executionCount: row.executionCount,
    executionIds: parseJsonArray(row.executionIdsJson),
    exits: JSON.parse(row.exitsJson) as AnnotatedTrade["exits"],
    durationMs: row.durationMs ?? undefined,
    annotations: {
      tags: parseJsonArray(row.tagsJson),
      mistakes: parseJsonArray(row.mistakesJson),
      playbook: row.playbookId ?? undefined,
      rating: row.rating ?? undefined,
      stopLoss: row.stopLoss ?? undefined,
      profitTarget: row.profitTarget ?? undefined,
      reviewed: row.reviewedAt !== null,
    },
  };
};

const csv = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** Stored symbols that match, compared in JavaScript: SQLite's upper() only knows ASCII. */
const symbolsMatching = (value: string): string[] => {
  const wanted = csv(value.toUpperCase());
  return db
    .selectDistinct({ symbol: trades.symbol })
    .from(trades)
    .all()
    .map((row) => row.symbol)
    .filter((symbol) => wanted.includes(symbol.toUpperCase()));
};

/** Filters that SQL decides exactly as `matchesFilters` does; any other one is only narrowed. */
const EXACT = new Set([
  "accounts",
  "accountIds",
  "playbookId",
  "direction",
  "assetClass",
  "symbol",
  "excludeSymbol",
  "reviewed",
]);
const isExact = (filters: TradeFilters) =>
  Object.entries(filters).every(
    ([key, value]) =>
      !value ||
      EXACT.has(key) ||
      // win, loss and breakeven depend on the tolerance, which only rowToTrade knows
      (key === "status" && (value === "open" || value === "closed")),
  );

/** A day key near `day`; wide enough that no time zone or stored offset can fall outside. */
const shiftDay = (day: string, days: number): string | null => {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(time)) return null;
  return new Date(time + days * 86_400_000).toISOString().slice(0, 10);
};

/** Never drops a row that `matchesFilters` would keep. */
const conditions = (f: TradeFilters): SQL | undefined => {
  const day = sql`coalesce(${trades.closedAt}, ${trades.openedAt})`;
  // a stored value that does not start like an ISO date is left to JavaScript
  const unusual = sql`${day} not glob '[0-9][0-9][0-9][0-9]-*'`;
  const from = f.from ? shiftDay(f.from, -2) : null;
  const to = f.to ? shiftDay(f.to, 3) : null;
  return and(
    f.accounts && csv(f.accounts).length
      ? inArray(trades.accountId, csv(f.accounts))
      : f.accounts
        ? sql`0`
        : undefined,
    f.playbookId ? eq(trades.playbookId, f.playbookId) : undefined,
    f.direction ? eq(trades.direction, f.direction as "long" | "short") : undefined,
    f.assetClass ? eq(trades.assetClass, f.assetClass) : undefined,
    f.symbol ? inArray(trades.symbol, symbolsMatching(f.symbol)) : undefined,
    f.excludeSymbol ? notInArray(trades.symbol, symbolsMatching(f.excludeSymbol)) : undefined,
    f.status === "open" ? eq(trades.status, "open") : undefined,
    f.status && f.status !== "open" ? ne(trades.status, "open") : undefined,
    f.reviewed === "yes"
      ? isNotNull(trades.reviewedAt)
      : f.reviewed
        ? isNull(trades.reviewedAt)
        : undefined,
    from ? sql`(${day} >= ${from} or ${unusual})` : undefined,
    to ? sql`(${day} < ${to} or ${unusual})` : undefined,
    ...csv(f.tag ?? "").map(
      (tag) =>
        sql`exists (select 1 from json_each(case when json_valid(${trades.tagsJson}) then ${trades.tagsJson} else '[]' end) where value = ${tag})`,
    ),
  );
};

/**
 * Order of equal open times, spelled out so pages are stable: by account when narrowed to accounts
 * (the order the account index gave), otherwise by insertion.
 */
const order = (f: TradeFilters) => [
  asc(trades.openedAt),
  ...(f.accounts ? [asc(trades.accountId)] : []),
  sql`${trades}.rowid`,
];

const merged = (filters: TradeFilters): TradeFilters => ({
  ...filters,
  accounts: filters.accounts ?? filters.accountIds?.join(","),
});

const decode = (all: TradeRow[]) => {
  const config = context();
  return all.map((row) => ({ row, trade: rowToTrade(row, config) }));
};

const split = (pairs: ReturnType<typeof decode>) => ({
  rows: pairs.map(({ row, trade }) => ({ ...row, status: trade.status })),
  trades: pairs.map((p) => p.trade),
});

/**
 * SQL narrows the rows before they are decoded. The core predicate remains authoritative for
 * timezone, risk and breakeven semantics.
 */
export const queryTrades = (
  filters: TradeFilters = {},
): { rows: TradeRow[]; trades: AnnotatedTrade[] } => {
  const effective = merged(filters);
  const all = db
    .select()
    .from(trades)
    .where(conditions(effective))
    .orderBy(...order(effective))
    .all();
  const timeZone = getTimeZone();
  return split(decode(all).filter(({ trade }) => matchesFilters(trade, effective, timeZone)));
};

/** One page of `queryTrades` plus the number of matches; reads only the page when SQL can. */
export const queryTradePage = (
  filters: TradeFilters,
  limit: number,
  offset: number,
): { rows: TradeRow[]; trades: AnnotatedTrade[]; total: number } => {
  const effective = merged(filters);
  if (!isExact(effective)) {
    const all = queryTrades(effective);
    return {
      rows: all.rows.slice(offset, offset + limit),
      trades: all.trades.slice(offset, offset + limit),
      total: all.rows.length,
    };
  }
  const where = conditions(effective);
  const page = db
    .select()
    .from(trades)
    .where(where)
    .orderBy(...order(effective))
    .limit(limit)
    .offset(offset)
    .all();
  const total = db.select({ n: count() }).from(trades).where(where).get()!.n;
  return { ...split(decode(page)), total };
};

export const getTradeByKey = (key: string): TradeRow | undefined =>
  db.select().from(trades).where(eq(trades.key, key)).get();

/**
 * The key of the trade an execution currently belongs to, after the latest rebuild. A fill's
 * trade key can change — e.g. editing the opening fill's time changes that trade's identity — so
 * callers that acted on a trade key before an edit should re-resolve it through this afterwards.
 */
export const tradeKeyForExecution = (accountId: string, executionId: string): string | null =>
  db
    .select({ key: trades.key, executionIdsJson: trades.executionIdsJson })
    .from(trades)
    .where(eq(trades.accountId, accountId))
    .all()
    .find((row) => parseJsonArray(row.executionIdsJson).includes(executionId))?.key ?? null;
