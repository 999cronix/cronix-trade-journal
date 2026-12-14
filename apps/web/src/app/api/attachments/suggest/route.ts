import { and, gte, lte } from "drizzle-orm";
import { db, trades, tradePlans, assetOutlooks } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { text, validDate } from "@/server/validation";
import { getTimeZone } from "@/server/settings";
import { matchScreenshotToTarget, parseScreenshotName } from "@/lib/screenshot-matcher";

const DAY = 86_400_000;

/** Read-only: proposes an owner for a screenshot (S-3). The user confirms before anything is stored. */
export const GET = handler((request: Request) => {
  const p = new URL(request.url).searchParams;
  const filename = p.get("filename") ?? "";
  requireValue(text(filename, 300) && filename, "filename is required.");
  const lastModifiedText = p.get("lastModified");
  const lastModified = lastModifiedText === null ? undefined : Number(lastModifiedText);
  requireValue(
    lastModified === undefined || (Number.isFinite(lastModified) && lastModified >= 0),
    "Invalid lastModified.",
  );
  const tradeId = p.get("tradeId") ?? undefined,
    planId = p.get("planId") ?? undefined,
    date = p.get("date") ?? undefined;
  requireValue(
    (tradeId === undefined || text(tradeId, 200)) &&
      (planId === undefined || text(planId, 200)) &&
      (date === undefined || validDate(date)),
    "Invalid page context.",
  );
  const timeZone = getTimeZone();

  // Only the days around the screenshot can matter, so only those rows are read.
  const parsed = parseScreenshotName(filename);
  const centre = parsed
    ? Date.parse(parsed.date)
    : lastModified !== undefined && lastModified > 0
      ? lastModified
      : Date.now();
  const lo = new Date(centre - 2 * DAY).toISOString();
  const hi = new Date(centre + 3 * DAY).toISOString();
  const candidates = {
    trades: db
      .select({
        key: trades.key,
        symbol: trades.symbol,
        direction: trades.direction,
        openedAt: trades.openedAt,
        closedAt: trades.closedAt,
      })
      .from(trades)
      .where(and(gte(trades.openedAt, lo), lte(trades.openedAt, hi)))
      .all(),
    plans: db
      .select({
        id: tradePlans.id,
        symbol: tradePlans.symbol,
        title: tradePlans.title,
        plannedAt: tradePlans.plannedAt,
      })
      .from(tradePlans)
      .where(and(gte(tradePlans.plannedAt, lo), lte(tradePlans.plannedAt, hi)))
      .all(),
    outlooks: db
      .select({ id: assetOutlooks.id, asset: assetOutlooks.asset, period: assetOutlooks.period })
      .from(assetOutlooks)
      .all(),
  };
  return ok(
    matchScreenshotToTarget(
      { filename, lastModified, timeZone, activePageContext: { tradeId, planId, date } },
      candidates,
    ),
  );
});
