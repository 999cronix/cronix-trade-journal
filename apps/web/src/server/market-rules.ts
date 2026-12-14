import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { and, desc, eq, ne, or } from "drizzle-orm";
import { dayKeyOf } from "@cronix/journal-core";
import { assetOutlooks, db, marketRuleObs, marketRuleStatus } from "@/db";
import { validateMarketRules, type MarketRule, type RuleStatus } from "@/lib/market-rules";
import { requireValue } from "./api";
import { newId, nowIso } from "./ids";
import { getTimeZone } from "./settings";
import { oneOf, text } from "./validation";

const CANDIDATES = [
  join(process.cwd(), "knowledge", "market-rules.json"),
  join(process.cwd(), "apps", "web", "knowledge", "market-rules.json"),
  // Neutral sample shipped with the repository; your own file above takes precedence.
  join(process.cwd(), "knowledge", "market-rules.example.json"),
  join(process.cwd(), "apps", "web", "knowledge", "market-rules.example.json"),
];
/** A state Felix set stays valid this long; an older one is treated as not set. */
export const STATE_MAX_AGE_DAYS = 14;

let cached: { path: string; mtime: number; rules: MarketRule[] } | null = null;

/** knowledge/market-rules.json, validated, read once and again when the file changes. */
export function loadMarketRules(): MarketRule[] {
  const path = CANDIDATES.find((p) => existsSync(p));
  if (!path) throw new Error("knowledge/market-rules.json is missing.");
  const mtime = statSync(path).mtimeMs;
  if (cached?.path !== path || cached.mtime !== mtime) {
    const result = validateMarketRules(JSON.parse(readFileSync(path, "utf8")));
    if (!result.ok) throw new Error(`market-rules.json is invalid: ${result.errors[0]}`);
    cached = { path, mtime, rules: result.rules };
  }
  return cached.rules;
}

/** Status per rule id; a rule without a row is a draft. */
export const ruleStatuses = (): Record<string, RuleStatus> =>
  Object.fromEntries(
    db
      .select()
      .from(marketRuleStatus)
      .all()
      .map((r) => [r.ruleId, r.status]),
  );

/** Every rule with its status, the note of the decision and the track record. */
export function listRules() {
  const decided = new Map(
    db
      .select()
      .from(marketRuleStatus)
      .all()
      .map((r) => [r.ruleId, r]),
  );
  const obs = db.select().from(marketRuleObs).all();
  return loadMarketRules().map((rule) => {
    const mine = obs.filter((o) => o.ruleId === rule.id);
    const row = decided.get(rule.id);
    return {
      ...rule,
      status: (row?.status ?? "draft") as RuleStatus,
      decidedAt: row?.decidedAt ?? null,
      decisionNote: row?.note ?? "",
      seen: mine.length,
      worked: mine.filter((o) => o.worked === 1).length,
    };
  });
}

/** Approve, reject or return to draft; every change keeps its date and note. */
export function setRuleStatus(ruleId: unknown, status: unknown, note: unknown) {
  requireValue(
    typeof ruleId === "string" && loadMarketRules().some((r) => r.id === ruleId),
    "Unknown rule.",
  );
  requireValue(oneOf(status, ["draft", "approved", "rejected"] as const), "Invalid status.");
  requireValue(note === undefined || text(note, 500), "The note is too long.");
  const row = {
    ruleId,
    status,
    decidedAt: nowIso(),
    note: typeof note === "string" ? note.trim() : "",
  };
  db.insert(marketRuleStatus)
    .values(row)
    .onConflictDoUpdate({ target: marketRuleStatus.ruleId, set: row })
    .run();
  return row;
}

/**
 * "I saw this" adds an observation for today and the symbol; "It worked" marks that one as
 * worked (or adds it). So one trade counts once, however often the buttons are used.
 */
export function recordObservation(body: Record<string, unknown>) {
  requireValue(
    typeof body.ruleId === "string" && loadMarketRules().some((r) => r.id === body.ruleId),
    "Unknown rule.",
  );
  requireValue(oneOf(body.kind, ["seen", "worked"] as const), "Invalid observation.");
  requireValue(text(body.symbol, 40), "Invalid symbol.");
  requireValue(body.note === undefined || text(body.note, 500), "The note is too long.");
  const date = dayKeyOf(nowIso(), getTimeZone());
  const symbol = (body.symbol as string).trim().toUpperCase();
  const worked = body.kind === "worked" ? 1 : 0;
  const where = and(
    eq(marketRuleObs.ruleId, body.ruleId as string),
    eq(marketRuleObs.date, date),
    eq(marketRuleObs.symbol, symbol),
  );
  const found = db.select().from(marketRuleObs).where(where).get();
  if (found) {
    if (worked && !found.worked) db.update(marketRuleObs).set({ worked: 1 }).where(where).run();
  } else {
    db.insert(marketRuleObs)
      .values({
        id: newId(),
        ruleId: body.ruleId as string,
        date,
        symbol,
        worked,
        note: typeof body.note === "string" ? body.note.trim() : "",
        createdAt: nowIso(),
      })
      .run();
  }
}

/**
 * The state Felix set per outlook asset (and `PAIR:…` key): the newest non-empty one that is at
 * most STATE_MAX_AGE_DAYS old. The Wyckoff phase, the re-entry flag and "valid until" come the same way.
 */
export function currentStates(now = Date.now()) {
  const oldest = new Date(now - STATE_MAX_AGE_DAYS * 86_400_000).toISOString();
  const rows = db
    .select()
    .from(assetOutlooks)
    .where(
      or(
        ne(assetOutlooks.state, ""),
        ne(assetOutlooks.wyckoffPhase, ""),
        ne(assetOutlooks.validUntil, ""),
      ),
    )
    .orderBy(desc(assetOutlooks.updatedAt))
    .all()
    .filter((r) => r.updatedAt >= oldest);
  const states: Record<string, string> = {};
  const wyckoff: Record<string, { phase: string; backInside: boolean }> = {};
  const validUntil: Record<string, string> = {};
  for (const row of rows) {
    if (row.validUntil && !(row.asset in validUntil)) validUntil[row.asset] = row.validUntil;
    if (row.state && !(row.asset in states)) states[row.asset] = row.state;
    if (row.wyckoffPhase && !(row.asset in wyckoff))
      wyckoff[row.asset] = { phase: row.wyckoffPhase, backInside: row.backInsideRange };
  }
  return { states, wyckoff, validUntil };
}

/** Everything the outlook and the plan editor need in one read. */
export const marketRulesPayload = () => {
  const rules = listRules();
  return {
    rules,
    ...currentStates(),
    drafts: rules.filter((r) => r.status === "draft").length,
  };
};
