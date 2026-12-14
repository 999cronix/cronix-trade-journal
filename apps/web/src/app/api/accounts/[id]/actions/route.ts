import { eq } from "drizzle-orm";
import { accounts, db, executions, trades } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { oneOf, readJsonBody, text } from "@/server/validation";
import { nowIso } from "@/server/ids";
import { rebuildAccount } from "@/server/rebuild";
import { syncAccount } from "@/server/sync";
import { createVerifiedBackup } from "@/server/backup";
import { removeTradeDependents } from "@/server/executions";

type Params = { params: Promise<{ id: string }> };

const ACTIONS = ["archive", "unarchive", "clear", "sync", "transfer"] as const;

export const POST = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const account = db.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!account) return bad("Account not found", 404);
  const raw = await readJsonBody(request);
  requireValue(oneOf(raw.action, ACTIONS), "Unknown action");
  requireValue(raw.toAccountId === undefined || text(raw.toAccountId, 200), "Invalid account.");
  // "toAccountId" is only used by "transfer".
  const body = { action: raw.action, toAccountId: raw.toAccountId as string | undefined };

  switch (body.action) {
    case "archive":
      db.update(accounts).set({ archivedAt: nowIso() }).where(eq(accounts.id, id)).run();
      return ok({ archived: true });
    case "unarchive":
      db.update(accounts).set({ archivedAt: null }).where(eq(accounts.id, id)).run();
      return ok({ archived: false });
    case "clear":
      createVerifiedBackup("pre-clear"); // irreversible: copy first, and nothing is deleted if that fails
      db.transaction((tx) => {
        removeTradeDependents(id);
        tx.delete(trades).where(eq(trades.accountId, id)).run();
        tx.delete(executions).where(eq(executions.accountId, id)).run();
      });
      return ok({ cleared: true });
    case "sync":
      return ok({ sync: await syncAccount(id) });
    case "transfer": {
      if (!body.toAccountId) return bad("toAccountId is required");
      const destinationId = body.toAccountId;
      const destination = db.select().from(accounts).where(eq(accounts.id, destinationId)).get();
      if (!destination) return bad("Destination account not found", 404);

      // Remember annotations before the move; trade keys are account-prefixed,
      // so after the rebuild they re-anchor under the destination's prefix.
      const sourceTrades = db.select().from(trades).where(eq(trades.accountId, id)).all();
      db.transaction((tx) => {
        tx.update(executions)
          .set({ accountId: destinationId })
          .where(eq(executions.accountId, id))
          .run();
        tx.delete(trades).where(eq(trades.accountId, id)).run();
      });
      rebuildAccount(destinationId);

      for (const source of sourceTrades) {
        const hasAnnotations =
          source.notes ||
          source.tagsJson ||
          source.mistakesJson ||
          source.playbookId ||
          source.rating !== null ||
          source.stopLoss !== null ||
          source.profitTarget !== null ||
          source.reviewedAt;
        if (!hasAnnotations) continue;
        const newKey = destinationId + source.key.slice(id.length);
        db.update(trades)
          .set({
            notes: source.notes,
            tagsJson: source.tagsJson,
            mistakesJson: source.mistakesJson,
            playbookId: source.playbookId,
            rating: source.rating,
            stopLoss: source.stopLoss,
            profitTarget: source.profitTarget,
            reviewedAt: source.reviewedAt,
          })
          .where(eq(trades.key, newKey))
          .run();
      }
      return ok({ transferred: true });
    }
    default:
      return bad("Unknown action");
  }
});
