import { readFilters } from "@cronix/journal-core";
import { computeMetrics, type TradeMetrics } from "@cronix/journal-core";
import { handler, ok, requireValue } from "@/server/api";
import { getTimeZone } from "@/server/settings";
import { queryTradePage, queryTrades, type TradeFilters } from "@/server/trades-query";

const filtersFrom = (url: URL): TradeFilters => readFilters(url.searchParams);

const MAX_LIMIT = 200;

const wholeNumber = (value: string | null, min: number, name: string): number | null => {
  if (value === null) return null;
  requireValue(/^\d{1,9}$/.test(value) && Number(value) >= min, `Invalid ${name}.`);
  return Number(value);
};

/**
 * Without `limit` every match is returned. With `limit` (capped at 200) and `offset` only that page
 * is, and `metrics=0` leaves out the metrics over all matches so the page reads only its own rows.
 * `X-Total-Count` always carries the number of matches.
 */
export const GET = handler(async (request: Request) => {
  const url = new URL(request.url);
  const limit = wholeNumber(url.searchParams.get("limit"), 1, "limit");
  const offset = wholeNumber(url.searchParams.get("offset"), 0, "offset") ?? 0;
  const filters = filtersFrom(url);
  const timeZone = getTimeZone();
  const size = limit === null ? null : Math.min(limit, MAX_LIMIT);
  let page: ReturnType<typeof queryTrades>;
  let metrics: TradeMetrics | undefined;
  let total: number;
  if (size !== null && url.searchParams.get("metrics") === "0") {
    const result = queryTradePage(filters, size, offset);
    page = result;
    total = result.total;
  } else {
    const all = queryTrades(filters);
    metrics = computeMetrics(all.trades, { timeZone });
    total = all.rows.length;
    const end = size === null ? undefined : offset + size;
    page = { rows: all.rows.slice(offset, end), trades: all.trades.slice(offset, end) };
  }
  const { rows, trades } = page;
  const listView = url.searchParams.get("view") === "list";
  return ok(
    {
      timeZone,
      trades: rows.map((row, index) => {
        const { notes, exitsJson, executionIdsJson, tagsJson, mistakesJson, ...summary } = row;
        return {
          ...(listView ? summary : row),
          tags: trades[index]!.annotations?.tags ?? [],
          mistakes: trades[index]!.annotations?.mistakes ?? [],
          reviewed: row.reviewedAt !== null,
        };
      }),
      metrics,
    },
    { headers: { "X-Total-Count": String(total) } },
  );
});
