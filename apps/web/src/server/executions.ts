import { and, eq, inArray } from "drizzle-orm";
import type { ImportedExecution } from "@cronix/journal-importers";
import { db, executions, accounts, importUploads, trades } from "@/db";
import { executionHash, newId, nowIso } from "./ids";
import { tradeKeyForExecution } from "./trades-query";
import { rebuildAccount } from "./rebuild";
import { getJournalDefaults } from "./settings";
import { defaultFee } from "@/lib/journal-defaults";
import { safeJsonParse } from "@/lib/safe-json";
import { requireValue } from "./api";
import { handOver, screenImport, takeOutHandTrades } from "./uploads";

export interface InsertResult {
  inserted: number;
  duplicates: number;
  /** Rows dropped because a broker or file record was unusable (sync/import only). */
  skipped: number;
  /** A few plain-language reasons for skipped rows, capped so payloads stay small. */
  skippedReasons: string[];
  /** CSV uploads only: the load tag and what the watermark / hand entries kept out. */
  uploadId?: string;
  beforeWatermark?: number;
  manualMatches?: number;
  /** Hand-entered trades replaced by the exact fills; their journaling moved over. */
  replacedTrades?: number;
}

/** A CSV upload gets a load tag and is screened against the watermark and hand entries. */
export interface UploadInfo {
  fileName: string;
  format: string;
}

export type ExecutionSource = "sync" | "import" | "manual";

const MAX_SKIP_REASONS = 5;

const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Plain-language reason a row can't be journaled, or null when the row is valid. */
export const executionProblem = (row: unknown, source: ExecutionSource): string | null => {
  if (!row || typeof row !== "object") return "Execution is missing.";
  const r = row as Partial<ImportedExecution>;
  const label = typeof r.symbol === "string" && r.symbol.trim() ? r.symbol.trim() : "execution";
  if (typeof r.symbol !== "string" || !r.symbol.trim()) return "An execution has no symbol.";
  if (!["buy", "sell"].includes(r.side as string)) return `${label}: side must be buy or sell.`;
  if (!isFiniteNumber(r.quantity) || r.quantity <= 0)
    return `${label}: quantity must be a finite positive number.`;
  if (!isFiniteNumber(r.price)) return `${label}: price must be a finite number.`;
  if (!isFiniteNumber(r.fee ?? 0)) return `${label}: fee must be a finite number.`;
  if (typeof r.executedAt !== "string" || !Number.isFinite(Date.parse(r.executedAt)))
    return `${label}: timestamp is missing or invalid.`;
  const meta = r.importMetadata;
  const metaOk =
    !meta ||
    (source === "import" &&
      typeof meta.id === "string" &&
      meta.id.length > 0 &&
      meta.id.length <= 2000 &&
      (meta.group === undefined ||
        (typeof meta.group === "string" && meta.group.length > 0 && meta.group.length <= 2000)) &&
      Number.isSafeInteger(meta.order) &&
      meta.order >= 0 &&
      (meta.reportedGrossPnl === undefined || Number.isFinite(meta.reportedGrossPnl)) &&
      (meta.preserveFee === undefined || typeof meta.preserveFee === "boolean"));
  if (!metaOk) return `${label}: invalid imported execution metadata.`;
  return null;
};

/**
 * Split a batch into usable rows and skip reasons. Manual entry is strict: the
 * whole batch is rejected on the first bad row. Broker syncs and file imports
 * are lenient: one odd record must not fail the entire batch, so bad rows are
 * dropped and counted for the caller to report.
 */
export const partitionExecutions = (
  rows: ImportedExecution[],
  source: ExecutionSource,
): { usable: ImportedExecution[]; skipped: number; skippedReasons: string[] } => {
  const usable: ImportedExecution[] = [];
  const skippedReasons: string[] = [];
  let skipped = 0;
  for (const row of rows) {
    const problem = executionProblem(row, source);
    if (problem === null) {
      usable.push(row);
      continue;
    }
    if (source === "manual") {
      requireValue(
        false,
        "Every execution needs a symbol, buy/sell side, finite positive quantity, price, fee and valid timestamp.",
      );
    }
    skipped++;
    if (skippedReasons.length < MAX_SKIP_REASONS) skippedReasons.push(problem);
  }
  return { usable, skipped, skippedReasons };
};

export interface ManualBody {
  accountId: string;
  executions: ImportedExecution[];
  notes?: string;
}

/** Validates a manual trade entry (raw fills) and normalises symbol and fee. */
export function manualEntry(body: ManualBody | null | undefined) {
  requireValue(
    body?.notes === undefined || (typeof body.notes === "string" && body.notes.length <= 100000),
    "Notes must be at most 100,000 characters.",
  );
  requireValue(
    body?.accountId && Array.isArray(body.executions) && body.executions.length > 0,
    "accountId and a non-empty executions array are required",
  );
  for (const row of body!.executions) {
    requireValue(
      row &&
        typeof row.symbol === "string" &&
        row.symbol.trim() &&
        ["buy", "sell"].includes(row.side) &&
        typeof row.executedAt === "string" &&
        Number.isFinite(Date.parse(row.executedAt)) &&
        Number.isFinite(row.quantity) &&
        row.quantity > 0 &&
        Number.isFinite(row.price) &&
        Number.isFinite(row.fee ?? 0),
      "every execution needs symbol, side, quantity > 0, price, executedAt",
    );
  }
  return {
    accountId: body!.accountId,
    notes: body!.notes,
    rows: body!.executions.map((row) => ({
      ...row,
      symbol: row.symbol.trim().toUpperCase(),
      fee: row.fee ?? 0,
    })),
  };
}

/** Insert fills, rebuild trades, and attach optional manual notes in one transaction. */
export const insertExecutions = (
  accountId: string,
  rows: ImportedExecution[],
  source: ExecutionSource,
  manualNotes?: string,
  upload?: UploadInfo,
): InsertResult => {
  requireValue(
    manualNotes === undefined ||
      (source === "manual" && typeof manualNotes === "string" && manualNotes.length <= 100000),
    "Manual trade notes must be at most 100,000 characters.",
  );
  requireValue(
    db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).get(),
    "Account not found.",
  );
  const partitioned = partitionExecutions(rows, source);
  const { skipped, skippedReasons } = partitioned;
  let { usable } = partitioned;
  requireValue(
    !usable.some((row) => row.ninjaTrader || row.importMetadata?.group?.startsWith("ninjatrader")),
    "NinjaTrader fills require the reviewed import endpoint.",
  );
  let inserted = 0;
  let duplicates = 0;
  let uploadMeta: Pick<
    InsertResult,
    "uploadId" | "beforeWatermark" | "manualMatches" | "replacedTrades"
  > = {};
  const createdAt = nowIso();
  const defaults = getJournalDefaults();
  const note = manualNotes?.trim() ? manualNotes : undefined;

  db.transaction((tx) => {
    if (source === "import") {
      const existingHashes = new Set(
        tx
          .select({ hash: executions.contentHash })
          .from(executions)
          .where(and(eq(executions.accountId, accountId), eq(executions.source, "import")))
          .all()
          .map((row) => row.hash),
      );
      for (const row of usable) {
        if (existingHashes.has(executionHash(row))) continue;
        const candidates = [row.legacyExecutedAt, row.executedAt.replace(/\.\d{3}Z$/, ".000Z")];
        requireValue(
          !candidates.some(
            (executedAt) =>
              executedAt &&
              executedAt !== row.executedAt &&
              existingHashes.has(executionHash({ ...row, executedAt })),
          ),
          "Matching imported fills have timestamps from an older parser or indistinguishable whole-second executions. Import the complete corrected history into a new journal account and compare it before retiring the old account; nothing was saved.",
        );
      }
    }
    let uploadId: string | undefined;
    let taken: ReturnType<typeof takeOutHandTrades> | undefined;
    // manual fill id -> the imported row that replaces it (its new id is known after insert)
    const replacingRow = new Map<string, ImportedExecution>();
    if (upload) {
      const screen = screenImport(accountId, usable);
      for (const m of screen.replacing) replacingRow.set(m.manual.id, m.row);
      usable = [...screen.fresh, ...screen.replacing.map((m) => m.row)];
      duplicates += screen.duplicates;
      taken = takeOutHandTrades(tx, accountId, screen.replacedTrades);
      uploadId = newId();
      const times = usable.map((row) => row.executedAt).sort();
      const manualMatches = screen.replacing.length + screen.keptManual.length;
      tx.insert(importUploads)
        .values({
          id: uploadId,
          accountId,
          fileName: upload.fileName,
          format: upload.format,
          inserted: 0,
          duplicates: screen.duplicates,
          beforeWatermark: screen.beforeWatermark,
          manualMatches,
          watermark: screen.watermark,
          fromTime: times[0] ?? null,
          toTime: times.at(-1) ?? null,
          createdAt,
        })
        .run();
      uploadMeta = {
        uploadId,
        beforeWatermark: screen.beforeWatermark,
        manualMatches,
        replacedTrades: screen.replacedTrades.length,
      };
    }
    const insertedIdOf = new Map<ImportedExecution, string>();
    const noteExecutionIds = new Set<string>();
    for (const row of usable) {
      const id = newId();
      const contentHash = executionHash(row);
      const result = tx
        .insert(executions)
        .values({
          id,
          accountId,
          symbol: row.symbol,
          side: row.side,
          quantity: row.quantity,
          price: row.price,
          fee: row.importMetadata?.preserveFee
            ? row.fee
            : defaultFee(row.fee, row.quantity, accountId, row.symbol, defaults),
          executedAt: row.executedAt,
          assetClass: row.assetClass ?? null,
          source,
          importMetadataJson: row.importMetadata ? JSON.stringify(row.importMetadata) : null,
          contentHash,
          createdAt,
          uploadId: uploadId ?? null,
        })
        .onConflictDoNothing()
        .run();
      if (result.changes > 0) {
        inserted++;
        insertedIdOf.set(row, id);
        if (note) noteExecutionIds.add(id);
      } else {
        duplicates++;
        if (note) {
          const existing = tx
            .select({ id: executions.id })
            .from(executions)
            .where(
              and(eq(executions.accountId, accountId), eq(executions.contentHash, contentHash)),
            )
            .get();
          if (existing) noteExecutionIds.add(existing.id);
        }
      }
    }
    // an upload that added nothing leaves no load tag behind
    if (uploadId && inserted === 0) {
      tx.delete(importUploads).where(eq(importUploads.id, uploadId)).run();
      delete uploadMeta.uploadId;
    } else if (uploadId)
      tx.update(importUploads)
        .set({ inserted, duplicates })
        .where(eq(importUploads.id, uploadId))
        .run();
    if (inserted > 0 || taken?.removed.length) rebuildAccount(accountId);
    if (uploadId && taken?.trades.length) {
      const newIdOfManual = new Map(
        [...replacingRow].flatMap(([manualId, row]) => {
          const id = insertedIdOf.get(row);
          return id ? [[manualId, id] as const] : [];
        }),
      );
      const replaced = handOver(tx, accountId, taken, newIdOfManual);
      tx.update(importUploads)
        .set({ replacedJson: JSON.stringify(replaced) })
        .where(eq(importUploads.id, uploadId))
        .run();
    }
    if (note) {
      const affected = tx
        .select({
          key: trades.key,
          notes: trades.notes,
          executionIdsJson: trades.executionIdsJson,
        })
        .from(trades)
        .where(eq(trades.accountId, accountId))
        .all();
      for (const trade of affected) {
        const ids = safeJsonParse<string[]>(trade.executionIdsJson, []);
        if (!ids.some((id) => noteExecutionIds.has(id))) continue;
        // Keep prior annotations when these fills extend or close an existing position.
        // Retrying the same submission must not append the note a second time.
        if (trade.notes === note || trade.notes?.endsWith(`\n\n${note}`)) continue;
        const notes = trade.notes?.trim() ? `${trade.notes}\n\n${note}` : note;
        requireValue(
          notes.length <= 100000,
          "Combined trade notes must be at most 100,000 characters.",
        );
        tx.update(trades).set({ notes }).where(eq(trades.key, trade.key)).run();
      }
    }
  });

  return { inserted, duplicates, skipped, skippedReasons, ...uploadMeta };
};

export interface ExecutionUpdate {
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
}

/**
 * Corrects one manually-entered fill (side, quantity, price, fee or time) and rebuilds its
 * account's trades from the change. Synced or imported fills are not editable here — the source
 * record would then disagree with the journal; fix them at the broker/file and re-sync or
 * re-import instead.
 */
/**
 * Returns the key of the trade this fill belongs to after the edit. Changing the opening fill's
 * time changes which trade it opens (a trade's identity includes its open time), so the caller
 * must follow this key rather than assume the trade it started from still exists under the old one.
 */
export const updateExecution = (
  accountId: string,
  id: string,
  patch: ExecutionUpdate,
): string | null => {
  const row = db
    .select({ symbol: executions.symbol, source: executions.source })
    .from(executions)
    .where(and(eq(executions.id, id), eq(executions.accountId, accountId)))
    .get();
  requireValue(row, "Execution not found.");
  requireValue(row.source === "manual", "Only manually entered executions can be edited.");
  db.update(executions)
    .set({ ...patch, contentHash: executionHash({ symbol: row.symbol, ...patch }) })
    .where(and(eq(executions.id, id), eq(executions.accountId, accountId)))
    .run();
  rebuildAccount(accountId);
  return tradeKeyForExecution(accountId, id);
};

/**
 * Deletes one manually-entered fill and rebuilds the account's trades. Returns the key of the
 * trade the neighbouring fills now form, or null when it was the trade's only fill (the trade is
 * gone). Synced or imported fills stay: the source would just bring them back.
 */
export const deleteExecution = (accountId: string, id: string): string | null => {
  const row = db
    .select({ source: executions.source })
    .from(executions)
    .where(and(eq(executions.id, id), eq(executions.accountId, accountId)))
    .get();
  requireValue(row, "Execution not found.");
  requireValue(row.source === "manual", "Only manually entered executions can be deleted.");
  const key = tradeKeyForExecution(accountId, id);
  const trade = key
    ? db.select({ ids: trades.executionIdsJson }).from(trades).where(eq(trades.key, key)).get()
    : undefined;
  const neighbour = (trade ? safeJsonParse<string[]>(trade.ids, []) : []).find(
    (other) => other !== id,
  );
  deleteExecutionsForTrades(accountId, [id]);
  return neighbour ? tradeKeyForExecution(accountId, neighbour) : null;
};

export const deleteExecutionsForTrades = (accountId: string, executionIds: string[]): void => {
  if (executionIds.length === 0) return;
  // One unit: a stop between the delete and the rebuild must not leave trades without fills.
  db.transaction(
    (tx) => {
      tx.delete(executions)
        .where(and(eq(executions.accountId, accountId), inArray(executions.id, executionIds)))
        .run();
      rebuildAccount(accountId);
    },
    { behavior: "immediate" },
  );
};

/**
 * Rows that point at a trade key without a foreign key (screenshots, rule checks, plans). Call it
 * inside the transaction that deletes the account's trades, before the trades go.
 */
export const removeTradeDependents = (accountId: string): void => {
  const keys = "SELECT key FROM trades WHERE account_id = ?";
  const client = db.$client;
  client
    .prepare(`DELETE FROM attachments WHERE owner_type = 'trade' AND owner_id IN (${keys})`)
    .run(accountId);
  client.prepare(`DELETE FROM trade_rule_checks WHERE trade_key IN (${keys})`).run(accountId);
  client
    .prepare(`UPDATE trade_plans SET trade_key = NULL WHERE trade_key IN (${keys})`)
    .run(accountId);
};

export const listExecutions = (accountId: string, ids?: string[]) => {
  if (ids && ids.length > 0) {
    return db
      .select()
      .from(executions)
      .where(and(eq(executions.accountId, accountId), inArray(executions.id, ids)))
      .all();
  }
  return db.select().from(executions).where(eq(executions.accountId, accountId)).all();
};
