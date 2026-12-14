import { eq, ne, and } from "drizzle-orm";
import { db, playbooks, trades } from "@/db";
import { safeJsonParse } from "@/lib/safe-json";
import { FOCUS_SETUP_MAX, playbookBodyError } from "@/lib/playbook-templates";
import { RequestError, bad, handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { nowIso } from "@/server/ids";

type Params = { params: Promise<{ id: string }> };

/** Fields whose change counts as "rules changed" (WB-32 "Rules last changed"). */
const RULE_KEYS = [
  "rules",
  "prerequisites",
  "triggers",
  "entryRule",
  "stopRule",
  "targetsRule",
  "managementRule",
  "invalidation",
] as const;

export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const existing = db.select().from(playbooks).where(eq(playbooks.id, id)).get();
  if (!existing) return bad("Playbook not found", 404);
  const body = await readJsonBody<LooseBody>(request);
  const problem = playbookBodyError(body, true);
  requireValue(problem === null, problem ?? "Invalid playbook.");
  if (body.isFocusSetup === true && !existing.isFocusSetup) {
    const others = db
      .select({ id: playbooks.id })
      .from(playbooks)
      .where(and(eq(playbooks.isFocusSetup, true), ne(playbooks.id, id)))
      .all();
    if (others.length >= FOCUS_SETUP_MAX)
      throw new RequestError(`At most ${FOCUS_SETUP_MAX} focus setups.`, 409, "CONFLICT");
  }
  const current: Record<(typeof RULE_KEYS)[number], unknown> = {
    rules: safeJsonParse<string[]>(existing.rulesJson, []),
    prerequisites: safeJsonParse<string[]>(existing.prerequisitesJson, []),
    triggers: safeJsonParse<string[]>(existing.triggersJson, []),
    entryRule: existing.entryRule,
    stopRule: existing.stopRule,
    targetsRule: existing.targetsRule,
    managementRule: existing.managementRule,
    invalidation: existing.invalidation,
  };
  const rulesChanged = RULE_KEYS.some(
    (key) => body[key] !== undefined && JSON.stringify(body[key]) !== JSON.stringify(current[key]),
  );
  db.update(playbooks)
    .set({
      name: body.name ?? existing.name,
      description: body.description ?? existing.description,
      rulesJson: body.rules ? JSON.stringify(body.rules) : existing.rulesJson,
      direction: body.direction ?? existing.direction,
      marketRegime: body.marketRegime ?? existing.marketRegime,
      prerequisitesJson: body.prerequisites
        ? JSON.stringify(body.prerequisites)
        : existing.prerequisitesJson,
      triggersJson: body.triggers ? JSON.stringify(body.triggers) : existing.triggersJson,
      entryRule: body.entryRule ?? existing.entryRule,
      stopRule: body.stopRule ?? existing.stopRule,
      targetsRule: body.targetsRule ?? existing.targetsRule,
      managementRule: body.managementRule ?? existing.managementRule,
      invalidation: body.invalidation ?? existing.invalidation,
      mistakesJson: body.mistakes ? JSON.stringify(body.mistakes) : existing.mistakesJson,
      source: body.source ?? existing.source,
      repGoal: body.repGoal ?? existing.repGoal,
      isFocusSetup: body.isFocusSetup ?? existing.isFocusSetup,
      rulesChangedAt: rulesChanged ? nowIso() : existing.rulesChangedAt,
    })
    .where(eq(playbooks.id, id))
    .run();
  return ok({ updated: true });
});

export const DELETE = handler(async (_request: Request, { params }: Params) => {
  const { id } = await params;
  if (!db.select({ id: playbooks.id }).from(playbooks).where(eq(playbooks.id, id)).get())
    return bad("Playbook not found", 404);
  db.transaction((tx) => {
    tx.update(trades).set({ playbookId: null }).where(eq(trades.playbookId, id)).run();
    tx.delete(playbooks).where(eq(playbooks.id, id)).run();
  });
  return ok({ deleted: true });
});
