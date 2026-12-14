import { and, eq, like } from "drizzle-orm";
import { assetOutlooks, attachments, db } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, requireFound, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";
import { getOrCreateOutlook, outlookView, structureValues } from "@/server/outlook";
import type { Horizon } from "@/lib/outlook-assets";
import { MARKET_PHASES } from "@/lib/trade-plan";

/**
 * GET /api/outlooks?asset=BTC&horizon=daily&period=2026-10-12 -> the outlook (created if new).
 * Without `asset`: the chart covers and the set states of the period, for the overview.
 */
export const GET = handler((request: Request) => {
  const p = new URL(request.url).searchParams;
  const horizon = p.get("horizon");
  requireValue(horizon === "daily" || horizon === "weekly", "Invalid horizon.");
  // no asset: the first chart image of every asset's note for the period, for the overview
  if (!p.get("asset")) {
    const rows = db
      .select({ asset: assetOutlooks.asset, id: assetOutlooks.id, state: assetOutlooks.state })
      .from(assetOutlooks)
      .where(
        and(eq(assetOutlooks.horizon, horizon), eq(assetOutlooks.period, p.get("period") ?? "")),
      )
      .all();
    const covers: Record<string, string> = {};
    const states: Record<string, string> = {};
    for (const row of rows) {
      if (row.state) states[row.asset] = row.state;
      const image = db
        .select({ id: attachments.id })
        .from(attachments)
        .where(
          and(
            eq(attachments.ownerType, "outlook"),
            eq(attachments.ownerId, row.id),
            like(attachments.mime, "image/%"),
          ),
        )
        .get();
      if (image) covers[row.asset] = image.id;
    }
    return ok({ covers, states });
  }
  const row = getOrCreateOutlook(p.get("asset") ?? "", horizon as Horizon, p.get("period") ?? "");
  return ok({ outlook: outlookView(row) });
});

/**
 * PUT { id, context?, marketPhase?, bigHigh?, bigLow?, innerHigh?, innerLow?, read?, validUntil?,
 * invalidation?, entryZone?, state?, keyLevel?, wyckoffPhase?, backInsideRange? } -> save them.
 */
export const PUT = handler(async (request: Request) => {
  const b = await readJsonBody<LooseBody>(request, { optional: true });
  requireValue(typeof b.id === "string", "Invalid outlook.");
  const set: Partial<typeof assetOutlooks.$inferInsert> = {};
  if (b.context !== undefined) {
    requireValue(
      typeof b.context === "string" && b.context.length <= 100_000,
      "Context is too long.",
    );
    set.context = b.context;
  }
  if (b.marketPhase !== undefined) {
    requireValue(
      b.marketPhase === "" || MARKET_PHASES.includes(b.marketPhase),
      "Invalid market phase.",
    );
    set.marketPhase = b.marketPhase;
  }
  const found = db
    .select({ id: assetOutlooks.id, asset: assetOutlooks.asset })
    .from(assetOutlooks)
    .where(eq(assetOutlooks.id, b.id))
    .get();
  requireFound(found, "Outlook not found.");
  Object.assign(set, structureValues(b, found.asset));
  db.update(assetOutlooks)
    .set({ ...set, updatedAt: nowIso() })
    .where(eq(assetOutlooks.id, b.id))
    .run();
  return ok({ saved: true });
});
