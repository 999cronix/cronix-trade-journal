import { desc, eq, sql } from "drizzle-orm";
import { parsePositions } from "@cronix/journal-importers";
import { db, positionRows, positionsSnapshots } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { newId, nowIso } from "@/server/ids";
import {
  RequestError,
  readJsonBody,
  text,
  validDate,
  oneOf,
  type LooseBody,
} from "@/server/validation";
import { compareSnapshots, summarizePositions } from "@/lib/positions-summary";

// Same ceiling as the trade import: Next buffers at most 10 MB of a request body.
const MAX_BYTES = 9.5 * 1024 * 1024;
const MAX_LINES = 50_000;

const rowsOf = (snapshotId: string) =>
  db.select().from(positionRows).where(eq(positionRows.snapshotId, snapshotId)).all();

/** Latest snapshot with weights and the change against the one before it, plus a short history. */
export const GET = handler((request: Request) => {
  const id = new URL(request.url).searchParams.get("id");
  const history = db
    .select({
      id: positionsSnapshots.id,
      source: positionsSnapshots.source,
      fileName: positionsSnapshots.fileName,
      asOf: positionsSnapshots.asOf,
      totalMarketValue: positionsSnapshots.totalMarketValue,
      totalUnrealizedPnl: positionsSnapshots.totalUnrealizedPnl,
    })
    .from(positionsSnapshots)
    .orderBy(desc(positionsSnapshots.asOf), desc(positionsSnapshots.createdAt), desc(sql`rowid`))
    .limit(30)
    .all();
  const chosen = id ? history.find((h) => h.id === id) : history[0];
  if (!chosen) return ok({ snapshot: null, changes: [], history, concentration: [] });
  const rows = rowsOf(chosen.id);
  const previous = history[history.findIndex((h) => h.id === chosen.id) + 1];
  const summary = summarizePositions(rows);
  return ok({
    snapshot: { ...chosen, rows, mixedCurrency: summary.mixedCurrency },
    changes: previous ? compareSnapshots(rows, rowsOf(previous.id)) : [],
    previousAsOf: previous?.asOf ?? null,
    concentration: summary.concentration,
    history,
  });
});

/**
 * Reads a pasted sheet, CSV/TSV or an IBKR activity statement from the request body. No broker is
 * contacted; `preview` writes nothing.
 */
export const POST = handler(async (request: Request) => {
  const body = await readJsonBody<LooseBody>(request, {
    maxBytes: MAX_BYTES,
    tooLargeMessage: "Files must be 9.5 MB or smaller.",
  });
  requireValue(text(body.content, MAX_BYTES) && body.content.trim(), "content is required.");
  requireValue(oneOf(body.mode, ["preview", "commit"] as const), "mode must be preview or commit.");
  requireValue(body.fileName === undefined || text(body.fileName, 300), "Invalid file name.");
  requireValue(body.asOf === undefined || validDate(body.asOf), "asOf must be YYYY-MM-DD.");
  requireValue(body.accountId === undefined || text(body.accountId, 200), "Invalid account.");
  let lines = 1;
  for (let at = body.content.indexOf("\n"); at !== -1; at = body.content.indexOf("\n", at + 1))
    if (++lines > MAX_LINES)
      throw new RequestError(`Files can have at most ${MAX_LINES} rows.`, 413);

  const parsed = parsePositions(body.content);
  requireValue(!parsed.errors?.length, parsed.errors?.[0] ?? "Could not read positions.");
  requireValue(parsed.positions.length > 0, "No positions found in this file.");
  const summary = summarizePositions(parsed.positions);
  const positions = parsed.positions.map((p, i) => ({ ...p, weightPct: summary.weights[i] }));
  const shared = {
    source: parsed.source,
    skippedRows: parsed.skippedRows,
    warnings: [
      ...parsed.warnings,
      ...(summary.mixedCurrency
        ? ["Positions are in several currencies, so no weights or totals are shown."]
        : []),
    ],
    concentration: summary.concentration,
  };
  if (body.mode === "preview") return ok({ ...shared, positions });

  const id = newId();
  db.transaction((tx) => {
    tx.insert(positionsSnapshots)
      .values({
        id,
        source: parsed.source,
        fileName: (body.fileName ?? "").slice(0, 300),
        accountId: body.accountId ?? null,
        asOf: body.asOf ?? nowIso().slice(0, 10),
        totalMarketValue: summary.totalMarketValue,
        totalUnrealizedPnl: summary.totalUnrealizedPnl,
        rawMetaJson: JSON.stringify({ skippedRows: parsed.skippedRows }),
        createdAt: nowIso(),
      })
      .run();
    for (const p of positions)
      tx.insert(positionRows)
        .values({
          id: newId(),
          snapshotId: id,
          symbol: p.symbol,
          assetClass: p.assetClass,
          side: p.side,
          quantity: p.quantity,
          avgCost: p.avgCost,
          markPrice: p.markPrice,
          marketValue: p.marketValue,
          unrealizedPnl: p.unrealizedPnl,
          currency: p.currency,
          weightPct: p.weightPct,
        })
        .run();
  });
  return ok({ ...shared, id, count: positions.length });
});

export const DELETE = handler((request: Request) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  requireValue(id && text(id, 200), "id is required.");
  const found = db
    .select({ id: positionsSnapshots.id })
    .from(positionsSnapshots)
    .where(eq(positionsSnapshots.id, id))
    .get();
  requireValue(found, "Snapshot not found.");
  db.delete(positionsSnapshots).where(eq(positionsSnapshots.id, id)).run();
  return ok({ deleted: true });
});
