import { eq, inArray } from "drizzle-orm";
import { db, trades } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { oneOf, readJsonBody, text } from "@/server/validation";
import { deleteExecutionsForTrades } from "@/server/executions";
import { nowIso } from "@/server/ids";
import { safeJsonParse } from "@/lib/safe-json";

const ACTIONS = ["review", "unreview", "tag", "untag", "playbook", "delete"] as const;
/** SQLite caps bound parameters per statement; a UI selection never gets near this. */
const MAX_KEYS = 2000;

export const POST = handler(async (request: Request) => {
  const raw = await readJsonBody(request);
  const { keys } = raw;
  requireValue(Array.isArray(keys) && keys.length > 0, "keys are required");
  requireValue(keys.length <= MAX_KEYS, `Select at most ${MAX_KEYS} trades at a time.`);
  requireValue(
    keys.every((k) => text(k, 500)),
    "keys must be trade keys.",
  );
  requireValue(oneOf(raw.action, ACTIONS), "Unknown action");
  requireValue(raw.tag === undefined || text(raw.tag, 200), "tag must be text");
  requireValue(
    raw.playbookId === undefined || raw.playbookId === null || text(raw.playbookId, 200),
    "playbookId must be text",
  );
  const body = {
    keys: keys as string[],
    action: raw.action,
    tag: raw.tag as string | undefined,
    playbookId: raw.playbookId as string | null | undefined,
  };
  const rows = db.select().from(trades).where(inArray(trades.key, body.keys)).all();

  switch (body.action) {
    case "review":
    case "unreview":
      db.update(trades)
        .set({ reviewedAt: body.action === "review" ? nowIso() : null })
        .where(inArray(trades.key, body.keys))
        .run();
      return ok({ updated: rows.length });
    case "tag":
    case "untag": {
      if (!body.tag) return bad("tag is required");
      const { tag } = body;
      // all rows or none: a stop halfway must not leave a half-tagged selection
      db.transaction(
        (tx) => {
          for (const row of rows) {
            const tags = new Set<string>(safeJsonParse<string[]>(row.tagsJson, []));
            if (body.action === "tag") tags.add(tag);
            else tags.delete(tag);
            tx.update(trades)
              .set({ tagsJson: JSON.stringify([...tags]) })
              .where(eq(trades.key, row.key))
              .run();
          }
        },
        { behavior: "immediate" },
      );
      return ok({ updated: rows.length });
    }
    case "playbook":
      db.update(trades)
        .set({ playbookId: body.playbookId ?? null })
        .where(inArray(trades.key, body.keys))
        .run();
      return ok({ updated: rows.length });
    case "delete": {
      const byAccount = new Map<string, string[]>();
      for (const row of rows) {
        const ids = safeJsonParse<string[]>(row.executionIdsJson, []);
        byAccount.set(row.accountId, [...(byAccount.get(row.accountId) ?? []), ...ids]);
      }
      db.transaction(
        () => {
          for (const [accountId, executionIds] of byAccount) {
            deleteExecutionsForTrades(accountId, executionIds);
          }
        },
        { behavior: "immediate" },
      );
      return ok({ deleted: rows.length });
    }
    default:
      return bad("Unknown action");
  }
});
