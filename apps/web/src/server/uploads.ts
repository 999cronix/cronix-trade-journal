import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import type { ImportedExecution } from "@cronix/journal-importers";
import {
  attachments,
  db,
  executions,
  importUploads,
  notes,
  tradePlans,
  tradeRuleChecks,
  trades,
} from "@/db";
import { MANUAL_WINDOW_MS, screenRows } from "@/lib/import-screen";
import { requireValue } from "./api";
import { executionHash } from "./ids";
import { rebuildAccount } from "./rebuild";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ExecutionRow = typeof executions.$inferSelect;

/** Journaling on a trade row; everything else on the row is recomputed by the rebuild. */
const ANNOTATIONS = [
  "notes",
  "tagsJson",
  "mistakesJson",
  "playbookId",
  "rating",
  "stopLoss",
  "profitTarget",
  "reviewedAt",
  "followedPlan",
  "emotion",
] as const;
type Annotations = Pick<typeof trades.$inferSelect, (typeof ANNOTATIONS)[number]>;

/** A hand-entered trade an upload replaced: its journaling and where it went. */
interface Handover {
  oldKey: string;
  newKey: string | null;
  annotations: Annotations;
}
export interface Replaced {
  executions: ExecutionRow[];
  trades: Handover[];
}

/** Latest fill any CSV upload brought into the account; older rows of a new file are skipped. */
export const accountWatermark = (accountId: string): string | null =>
  db
    .select({ at: max(executions.executedAt) })
    .from(executions)
    .where(and(eq(executions.accountId, accountId), eq(executions.source, "import")))
    .get()?.at ?? null;

/**
 * Splits parsed rows into new ones and the kinds that must not be stored again, and finds the
 * hand-entered trades the file replaces: every trade with a matched fill whose fills all lie
 * inside the file's time span (otherwise replacing it would cut a position in half).
 */
export function screenImport(accountId: string, rows: ImportedExecution[]) {
  const existing = db.select().from(executions).where(eq(executions.accountId, accountId)).all();
  const watermark = accountWatermark(accountId);
  const screen = screenRows(rows, {
    watermark,
    hashes: new Set(existing.map((e) => e.contentHash)),
    manual: existing.filter((e) => e.source === "manual"),
    hash: executionHash,
  });
  const times = rows.map((r) => Date.parse(r.executedAt));
  const from = Math.min(...times) - MANUAL_WINDOW_MS;
  const to = Math.max(...times) + MANUAL_WINDOW_MS;
  const byId = new Map(existing.map((e) => [e.id, e]));
  const matchedIds = new Set(screen.manualMatches.map((m) => m.manual.id));
  const manualTrades = db
    .select()
    .from(trades)
    .where(eq(trades.accountId, accountId))
    .all()
    .map((t) => ({ ...t, ids: JSON.parse(t.executionIdsJson) as string[] }))
    .filter((t) => t.ids.every((id) => byId.get(id)?.source === "manual"));
  const inside = (t: (typeof manualTrades)[number]) =>
    t.ids.every((id) => {
      const at = Date.parse(byId.get(id)!.executedAt);
      return at >= from && at <= to;
    });
  const replacedTrades = manualTrades.filter(
    (t) => t.ids.some((id) => matchedIds.has(id)) && inside(t),
  );
  const replacedIds = new Set(replacedTrades.flatMap((t) => t.ids));
  return {
    watermark,
    fresh: screen.fresh,
    beforeWatermark: screen.beforeWatermark,
    duplicates: screen.duplicates,
    /** Imported in place of a hand entry, which goes together with its whole trade. */
    replacing: screen.manualMatches.filter((m) => replacedIds.has(m.manual.id)),
    /** Hand entry kept: its trade reaches outside this file, so the row is skipped. */
    keptManual: screen.manualMatches.filter((m) => !replacedIds.has(m.manual.id)),
    replacedTrades,
    /** Hand trades inside the file's span that no fill matched: likely duplicates to check. */
    unmatchedManualTrades: manualTrades.filter(
      (t) => !t.ids.some((id) => matchedIds.has(id)) && inside(t),
    ),
  };
}

/** Points every reference to a trade (screenshots, rule checks, notes, plans) at another key. */
function moveReferences(tx: Tx, from: string, to: string) {
  tx.update(attachments)
    .set({ ownerId: to })
    .where(and(eq(attachments.ownerType, "trade"), eq(attachments.ownerId, from)))
    .run();
  tx.update(tradeRuleChecks).set({ tradeKey: to }).where(eq(tradeRuleChecks.tradeKey, from)).run();
  tx.update(notes).set({ tradeKey: to }).where(eq(notes.tradeKey, from)).run();
  tx.update(tradePlans).set({ tradeKey: to }).where(eq(tradePlans.tradeKey, from)).run();
}

const snapshot = (t: typeof trades.$inferSelect): Annotations =>
  Object.fromEntries(ANNOTATIONS.map((k) => [k, t[k]])) as Annotations;

/** Journaling of the hand entry wins; notes of two trades landing on one are joined. */
function applyAnnotations(tx: Tx, key: string, from: Annotations) {
  const target = tx.select().from(trades).where(eq(trades.key, key)).get();
  if (!target) return;
  const set: Record<string, unknown> = {};
  for (const k of ANNOTATIONS) {
    const value = from[k];
    if (value === null || value === "" || value === "[]") continue;
    set[k] =
      k === "notes" && target.notes?.trim() && target.notes !== value
        ? `${target.notes}\n\n${value}`
        : value;
  }
  if (Object.keys(set).length) tx.update(trades).set(set).where(eq(trades.key, key)).run();
}

const tradeKeyOf = (tx: Tx, accountId: string, executionId: string) =>
  tx
    .select({ key: trades.key })
    .from(trades)
    .where(
      and(
        eq(trades.accountId, accountId),
        sql`${trades.executionIdsJson} LIKE ${`%"${executionId}"%`}`,
      ),
    )
    .get()?.key ?? null;

/** Before inserting: take the replaced hand trades out, remembering their fills and journaling. */
export function takeOutHandTrades(
  tx: Tx,
  accountId: string,
  replacedTrades: ReturnType<typeof screenImport>["replacedTrades"],
) {
  const ids = replacedTrades.flatMap((t) => t.ids);
  if (!ids.length) return { removed: [] as ExecutionRow[], trades: replacedTrades };
  const scope = and(eq(executions.accountId, accountId), inArray(executions.id, ids));
  const removed = tx.select().from(executions).where(scope).all();
  tx.delete(executions).where(scope).run();
  return { removed, trades: replacedTrades };
}

/** After the rebuild: hand each replaced trade's journaling to the trade its fill landed in. */
export function handOver(
  tx: Tx,
  accountId: string,
  taken: ReturnType<typeof takeOutHandTrades>,
  newIdOfManual: Map<string, string>,
): Replaced {
  const handovers = taken.trades.map((t): Handover => {
    const execId = t.ids.map((id) => newIdOfManual.get(id)).find(Boolean);
    const newKey = execId ? tradeKeyOf(tx, accountId, execId) : null;
    const annotations = snapshot(t);
    if (newKey && newKey !== t.key) {
      applyAnnotations(tx, newKey, annotations);
      moveReferences(tx, t.key, newKey);
    }
    return { oldKey: t.key, newKey, annotations };
  });
  return { executions: taken.removed, trades: handovers };
}

export const listUploads = (accountId: string) =>
  db
    .select({
      id: importUploads.id,
      fileName: importUploads.fileName,
      format: importUploads.format,
      inserted: importUploads.inserted,
      duplicates: importUploads.duplicates,
      beforeWatermark: importUploads.beforeWatermark,
      manualMatches: importUploads.manualMatches,
      createdAt: importUploads.createdAt,
    })
    .from(importUploads)
    .where(eq(importUploads.accountId, accountId))
    .orderBy(desc(importUploads.createdAt))
    .all();

/**
 * Undo an upload: its fills go, the hand entries it replaced come back with their journaling,
 * the trades are rebuilt, and the watermark falls back.
 */
export function removeUpload(id: string) {
  const upload = db.select().from(importUploads).where(eq(importUploads.id, id)).get();
  requireValue(upload, "Upload not found.");
  const replaced = JSON.parse(upload.replacedJson) as Replaced;
  db.transaction((tx) => {
    tx.delete(executions)
      .where(and(eq(executions.accountId, upload.accountId), eq(executions.uploadId, id)))
      .run();
    if (replaced.executions.length) tx.insert(executions).values(replaced.executions).run();
    tx.delete(importUploads).where(eq(importUploads.id, id)).run();
    rebuildAccount(upload.accountId);
    for (const h of replaced.trades) {
      if (!h.newKey || h.newKey === h.oldKey) continue;
      moveReferences(tx, h.newKey, h.oldKey);
      applyAnnotations(tx, h.oldKey, h.annotations);
    }
  });
  return upload;
}

/** The load tags of a trade: the uploads its fills came from (manual/sync fills have none). */
export const uploadsOf = (uploadIds: (string | null)[]) => {
  const ids = [...new Set(uploadIds.filter((id): id is string => !!id))];
  return ids.length
    ? db
        .select({
          id: importUploads.id,
          fileName: importUploads.fileName,
          createdAt: importUploads.createdAt,
        })
        .from(importUploads)
        .where(inArray(importUploads.id, ids))
        .all()
    : [];
};
