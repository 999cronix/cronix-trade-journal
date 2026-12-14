import { inArray } from "drizzle-orm";
import { readFilters } from "@cronix/journal-core";
import { db, tradePlans } from "@/db";
import { handler, ok } from "@/server/api";
import { queryTrades } from "@/server/trades-query";
import { disciplineReport, mirrorSplit } from "@/lib/discipline";
import { seriesInputs } from "@/lib/series-spread";

/** GET /api/discipline?<filters> -> followed-plan vs broken-plan trades, by result and emotion. */
export const GET = handler((request: Request) => {
  const { rows, trades } = queryTrades(readFilters(new URL(request.url).searchParams));
  const keys = rows.map((r) => r.key);
  // a trade not judged on its own page takes the verdict of its linked plan
  const planVerdict = new Map(
    (keys.length
      ? db
          .select({ key: tradePlans.tradeKey, followed: tradePlans.followedPlan })
          .from(tradePlans)
          .where(inArray(tradePlans.tradeKey, keys))
          .all()
      : []
    ).map((p) => [p.key, p.followed]),
  );
  const items = rows.map((row, i) => ({
    trade: trades[i]!,
    followed: row.followedPlan ?? planVerdict.get(row.key) ?? null,
    emotion: row.emotion,
  }));
  return ok({
    ...disciplineReport(items),
    // B-127 mirror split and the WB-28 inputs, on the same filters
    mirror: mirrorSplit(items),
    series: seriesInputs(trades),
  });
});
