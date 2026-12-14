import {
  FORMATS,
  parseAuto,
  parseWithMapping,
  readHeaders,
  type GenericMapping,
  type ImportedExecution,
} from "@cronix/journal-importers";
import { bad, handler, ok, requireValue } from "@/server/api";
import { RequestError, readJsonBody, text, type LooseBody } from "@/server/validation";
import { insertExecutions } from "@/server/executions";
import { screenImport } from "@/server/uploads";
import { getImportTimeZone } from "@/server/settings";
import { isTimeZone } from "@/lib/timezone";
import type { ImportReviewOptions } from "@/lib/import-review";
import { previewNinjaTraderImport, commitNinjaTraderImport } from "@/server/ninjatrader-import";

interface ImportBody {
  mode: "preview" | "commit";
  content: string;
  accountId?: string;
  /** Column mapping when auto-detection found nothing. */
  mapping?: GenericMapping;
  timeZone?: string;
  fileName?: string;
  symbol?: string;
  review?: ImportReviewOptions;
}

/**
 * One endpoint, two steps. Preview parses and reports what WOULD be imported;
 * nothing is guessed silently, exactly because the file formats in the wild
 * drift. Commit inserts with dedup, so re-importing the same file is a no-op.
 */
/** A broker statement is a few MB; these bound memory and parse time for hostile files. */
// Next's middleware buffers at most 10 MB of a request body, so the limit sits just below it.
const MAX_IMPORT_BYTES = 9.5 * 1024 * 1024;
const MAX_IMPORT_LINES = 250_000;

export const POST = handler(async (request: Request) => {
  const body = (await readJsonBody<LooseBody>(request, {
    maxBytes: MAX_IMPORT_BYTES,
  })) as ImportBody;
  if (typeof body.content !== "string" || !body.content) return bad("content is required");
  let lines = 1;
  for (let at = body.content.indexOf("\n"); at !== -1; at = body.content.indexOf("\n", at + 1))
    if (++lines > MAX_IMPORT_LINES)
      throw new RequestError(`Files can have at most ${MAX_IMPORT_LINES} rows.`, 413);
  if (body.accountId !== undefined && !text(body.accountId, 200)) return bad("Invalid account");
  if (body.mapping !== undefined && (typeof body.mapping !== "object" || body.mapping === null))
    return bad("Invalid mapping");
  if (!["preview", "commit"].includes(body.mode)) return bad("mode must be preview or commit");
  if (body.symbol !== undefined && (typeof body.symbol !== "string" || body.symbol.length > 100))
    return bad("Invalid symbol");
  if (body.fileName !== undefined && typeof body.fileName !== "string")
    return bad("Invalid filename");
  if (body.timeZone !== undefined)
    requireValue(isTimeZone(body.timeZone), "Enter a valid IANA statement timezone.");
  const timeZone = body.timeZone ?? getImportTimeZone();

  const parsed = body.mapping
    ? parseWithMapping(body.content, body.mapping, { timeZone })
    : parseAuto(body.content, { timeZone, fileName: body.fileName, symbol: body.symbol });

  if (!parsed) {
    return ok({
      detected: null,
      timeZone,
      headers: readHeaders(body.content),
      needsMapping: true,
    });
  }

  if (body.mode === "preview") {
    const symbols = [...new Set(parsed.executions.map((e) => e.symbol))];
    return ok({
      detected: parsed.format,
      timeZone,
      needsMapping: false,
      executions: parsed.executions.slice(0, 50),
      totals: {
        executions: parsed.executions.length,
        symbols: symbols.length,
        skippedRows: parsed.skippedRows,
        from: parsed.executions.reduce<string | null>(
          (min, e) => (min === null || e.executedAt < min ? e.executedAt : min),
          null,
        ),
        to: parsed.executions.reduce<string | null>(
          (max, e) => (max === null || e.executedAt > max ? e.executedAt : max),
          null,
        ),
      },
      warnings: parsed.warnings,
      errors: parsed.errors,
      needsSymbol: parsed.needsSymbol,
      // what a commit into this account would actually add (NinjaTrader has its own review)
      screen:
        body.accountId && parsed.format !== "ninjatrader"
          ? summarizeScreen(screenImport(body.accountId, parsed.executions as ImportedExecution[]))
          : undefined,
      reconciliation:
        parsed.format === "ninjatrader" && body.accountId
          ? previewNinjaTraderImport(body.accountId, parsed, body.content, timeZone, body.review)
          : undefined,
    });
  }

  if (!body.accountId) return bad("accountId is required to commit");
  if (parsed.errors?.length) return bad(parsed.errors.join(" "));
  if (parsed.executions.length === 0) return bad("No executions to import");
  const result =
    parsed.format === "ninjatrader"
      ? commitNinjaTraderImport(body.accountId, parsed, body.content, timeZone, body.review)
      : insertExecutions(
          body.accountId,
          parsed.executions as ImportedExecution[],
          "import",
          undefined,
          { fileName: (body.fileName ?? "").slice(0, 200) || "upload.csv", format: parsed.format },
        );
  // Invalid rows are skipped with a warning rather than failing the whole file.
  const warnings = [
    ...(parsed.warnings ?? []),
    ...(result.skipped > 0
      ? [
          `${result.skipped} row(s) were skipped because they could not be journaled: ${result.skippedReasons.join(" ")}`,
        ]
      : []),
  ];
  return ok({ detected: parsed.format, ...result, warnings });
});

const summarizeScreen = (screen: ReturnType<typeof screenImport>) => {
  const trade = (t: ReturnType<typeof screenImport>["replacedTrades"][number]) => ({
    symbol: t.symbol,
    direction: t.direction,
    openedAt: t.openedAt,
    quantity: t.quantity,
    avgEntry: t.avgEntry,
    journaled: !!(t.notes?.trim() || t.reviewedAt || t.playbookId || t.rating),
  });
  return {
    watermark: screen.watermark,
    fresh: screen.fresh.length + screen.replacing.length,
    beforeWatermark: screen.beforeWatermark,
    duplicates: screen.duplicates,
    keptManual: screen.keptManual.length,
    replacedTrades: screen.replacedTrades.map(trade),
    unmatchedManualTrades: screen.unmatchedManualTrades.map(trade),
  };
};

/** The import page lists what auto-detection understands. */
export const GET = handler(() => ok({ formats: FORMATS.map(({ id, label }) => ({ id, label })) }));
