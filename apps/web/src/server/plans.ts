import { and, eq, gte, lte } from "drizzle-orm";
import { accounts, attachments, db, playbooks, tradePlans, trades } from "@/db";
import {
  DEFAULT_PLAN_RULES,
  MARKET_PHASES,
  PLAN_STATUSES,
  TIMEFRAMES,
  type PlanStatus,
  type Scenario,
} from "@/lib/trade-plan";
import { MIND_IDS } from "@/lib/plan-mind";
import { parseAddChecks, validAddChecks } from "@/lib/trade-gates";
import {
  mirrorTarget,
  parseTargets,
  validSteps,
  validTargets,
  type PlanStep,
} from "@/lib/plan-lists";
import { safeJsonParse } from "@/lib/safe-json";
import {
  CVD_READS,
  confluenceLabel,
  finishProblems,
  normalizeLevel,
  ORDER_TYPES,
  parseConfluences,
  validConfluences,
  validLevels,
  validReactions,
  type PlanLevel,
  type Reactions,
} from "@/lib/plan-validator";
import { requireValue } from "./api";
import { requireFound, text } from "./validation";
import { nowIso } from "./ids";
import { getSetting } from "./settings";

export const PLAN_ATTACHMENT = "plan";

const price = (value: unknown) =>
  value === null || (typeof value === "number" && Number.isFinite(value));
const strings = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) && value.length <= 100 && value.every((v) => text(v, max));

export const getPlanRules = (): string[] => {
  const raw = getSetting("planRules");
  return raw ? safeJsonParse<string[]>(raw, DEFAULT_PLAN_RULES) : DEFAULT_PLAN_RULES;
};
export const validRules = (value: unknown): value is string[] => strings(value, 300);

const SETUP_TYPES = ["", "stefan-1", "stefan-2", "custom"];
const validMind = (value: unknown): value is Record<string, string> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(([id, answer]) =>
    id === "v" ? answer === "2" : MIND_IDS.includes(id) && text(answer, 1000),
  );

type Row = typeof tradePlans.$inferSelect;
export const toPlan = ({
  confluencesJson,
  scenariosJson,
  checkedJson,
  targetsJson,
  stepsJson,
  mindJson,
  addChecksJson,
  levelsJson,
  reactionsJson,
  ...row
}: Row) => ({
  ...row,
  // `confluences` stays the plain labels other screens read; the editor works on the items
  confluences: parseConfluences(confluencesJson).map(confluenceLabel),
  confluenceItems: parseConfluences(confluencesJson),
  levels: safeJsonParse<PlanLevel[]>(levelsJson, []),
  reactions: safeJsonParse<Reactions>(reactionsJson, {}),
  scenarios: safeJsonParse<Scenario[]>(scenariosJson, []),
  checked: safeJsonParse<string[]>(checkedJson, []),
  targets: parseTargets(targetsJson, row.target),
  steps: safeJsonParse<PlanStep[]>(stepsJson, []),
  // answers to questions that no longer exist (the list was trimmed) are dropped
  // `v` (WB-16) is stored as the number 2 and read back as "2"
  mind: Object.fromEntries(
    Object.entries(safeJsonParse<Record<string, string | number>>(mindJson, {}))
      .filter(([id]) => id === "v" || MIND_IDS.includes(id))
      .map(([id, answer]) => [id, String(answer)]),
  ),
  addChecks: parseAddChecks(addChecksJson),
});

export const findPlan = (id: string) => {
  const row = db.select().from(tradePlans).where(eq(tradePlans.id, id)).get();
  requireFound(row, "Trade plan not found.");
  return row;
};

/** Validates the fields present in `b` and maps them onto columns. */
export function planValues(b: Record<string, unknown>) {
  const set: Partial<typeof tradePlans.$inferInsert> = {};
  if (b.symbol !== undefined) {
    requireValue(text(b.symbol, 40) && b.symbol.trim(), "Enter a symbol.");
    set.symbol = b.symbol.trim().toUpperCase();
  }
  if (b.direction !== undefined) {
    requireValue(b.direction === "long" || b.direction === "short", "Invalid direction.");
    set.direction = b.direction;
  }
  if (b.status !== undefined) {
    requireValue(PLAN_STATUSES.includes(b.status as PlanStatus), "Invalid status.");
    set.status = b.status as PlanStatus;
  }
  if (b.plannedAt !== undefined) {
    requireValue(text(b.plannedAt, 40) && !isNaN(Date.parse(b.plannedAt)), "Invalid date.");
    set.plannedAt = new Date(b.plannedAt).toISOString();
  }
  if (b.timeframe !== undefined) {
    requireValue(b.timeframe === "" || TIMEFRAMES.includes(String(b.timeframe)), "Invalid TF.");
    set.timeframe = String(b.timeframe);
  }
  if (b.accountId !== undefined) {
    requireValue(
      b.accountId === null ||
        (text(b.accountId, 200) &&
          db.select().from(accounts).where(eq(accounts.id, b.accountId)).get()),
      "Account not found.",
    );
    set.accountId = b.accountId;
  }
  if (b.playbookId !== undefined) {
    requireValue(
      b.playbookId === null ||
        (text(b.playbookId, 200) &&
          db.select().from(playbooks).where(eq(playbooks.id, b.playbookId)).get()),
      "Strategy not found.",
    );
    set.playbookId = b.playbookId;
  }
  for (const key of [
    "entry",
    "stop",
    "target",
    "size",
    "riskAmount",
    "rangeHigh",
    "rangeLow",
  ] as const)
    if (b[key] !== undefined) {
      requireValue(price(b[key]), `Invalid ${key}.`);
      set[key] = b[key] as number | null;
    }
  for (const key of ["thesis", "invalidation", "management", "review"] as const)
    if (b[key] !== undefined) {
      requireValue(text(b[key], 100_000), `${key} is too long.`);
      set[key] = b[key] as string;
    }
  if (b.emotion !== undefined) {
    requireValue(text(b.emotion, 40), "Invalid emotion.");
    set.emotion = b.emotion;
  }
  if (b.marketPhase !== undefined) {
    requireValue(
      b.marketPhase === "" || MARKET_PHASES.includes(b.marketPhase as string),
      "Invalid market phase.",
    );
    set.marketPhase = b.marketPhase as string;
  }
  if (b.confluences !== undefined && b.confluenceItems === undefined) {
    requireValue(strings(b.confluences, 80), "Invalid confluences.");
    set.confluencesJson = JSON.stringify(b.confluences.map((c) => c.trim()).filter(Boolean));
  }
  if (b.confluenceItems !== undefined) {
    requireValue(validConfluences(b.confluenceItems), "Invalid confluences.");
    set.confluencesJson = JSON.stringify(
      b.confluenceItems.map((c) =>
        typeof c === "string"
          ? c.trim()
          : { cat: c.cat.trim(), ...(c.note?.trim() ? { note: c.note.trim() } : {}) },
      ),
    );
  }
  if (b.checked !== undefined) {
    requireValue(strings(b.checked, 300), "Invalid rule checks.");
    set.checkedJson = JSON.stringify(b.checked);
  }
  if (b.scenarios !== undefined) {
    requireValue(
      Array.isArray(b.scenarios) &&
        b.scenarios.length <= 30 &&
        b.scenarios.every(
          (s: Scenario) =>
            text(s?.if, 1000) &&
            text(s?.then, 1000) &&
            (s.label === undefined || text(s.label, 80)) &&
            (s.reclaim_required === undefined || typeof s.reclaim_required === "boolean"),
        ),
      "Invalid scenarios.",
    );
    set.scenariosJson = JSON.stringify(
      (b.scenarios as Scenario[]).map((s) => ({
        if: s.if,
        then: s.then,
        ...(s.label ? { label: s.label } : {}),
        ...(s.reclaim_required === true ? { reclaim_required: true } : {}),
      })),
    );
  }
  if (b.tradeKey !== undefined) {
    requireValue(
      b.tradeKey === null ||
        (text(b.tradeKey, 400) &&
          db.select({ key: trades.key }).from(trades).where(eq(trades.key, b.tradeKey)).get()),
      "Trade not found.",
    );
    set.tradeKey = b.tradeKey;
  }
  if (b.followedPlan !== undefined) {
    requireValue(b.followedPlan === null || typeof b.followedPlan === "boolean", "Invalid value.");
    set.followedPlan = b.followedPlan;
  }
  if (b.title !== undefined) {
    requireValue(text(b.title, 120), "Title is too long.");
    set.title = b.title;
  }
  if (b.horizon !== undefined) {
    requireValue(b.horizon === "daily" || b.horizon === "weekly", "Invalid horizon.");
    set.horizon = b.horizon;
  }
  if (b.setupType !== undefined) {
    requireValue(SETUP_TYPES.includes(b.setupType as string), "Invalid setup type.");
    set.setupType = b.setupType as string;
  }
  if (b.indicators !== undefined) {
    requireValue(text(b.indicators, 2000), "Indicators are too long.");
    set.indicators = b.indicators;
  }
  if (b.targets !== undefined) {
    requireValue(validTargets(b.targets), "Invalid targets.");
    set.targetsJson = JSON.stringify(b.targets);
    set.target = mirrorTarget(b.targets);
  }
  if (b.steps !== undefined) {
    requireValue(validSteps(b.steps), "Invalid management steps.");
    set.stepsJson = JSON.stringify(b.steps);
  }
  if (b.mind !== undefined) {
    requireValue(validMind(b.mind), "Invalid mind answers.");
    set.mindJson = JSON.stringify(b.mind.v === "2" ? { ...b.mind, v: 2 } : b.mind);
  }
  if (b.addChecks !== undefined) {
    requireValue(validAddChecks(b.addChecks), "Invalid add checks.");
    set.addChecksJson = JSON.stringify(b.addChecks);
  }
  if (b.ready !== undefined) {
    requireValue(typeof b.ready === "boolean", "Invalid value.");
    set.readyAt = b.ready ? nowIso() : null;
  }
  if (b.mindSkip !== undefined) {
    requireValue(text(b.mindSkip, 500), "Skip reason is too long.");
    set.mindSkip = b.mindSkip;
  }
  if (b.riskOverride !== undefined) {
    requireValue(text(b.riskOverride, 500), "Override reason is too long.");
    set.riskOverride = b.riskOverride;
  }
  for (const [key, max] of [
    ["context", 5000],
    ["trigger", 1000],
    ["whatHappened", 10_000],
    ["rangeTf", 20],
    ["activation", 500],
  ] as const)
    if (b[key] !== undefined) {
      requireValue(text(b[key], max), `${key} is too long.`);
      set[key] = b[key] as string;
    }
  if (b.orderType !== undefined) {
    requireValue(
      b.orderType === "" || ORDER_TYPES.some((o) => o.value === b.orderType),
      "Invalid order type.",
    );
    set.orderType = b.orderType as string;
  }
  if (b.cvdRead !== undefined) {
    requireValue(
      b.cvdRead === "" || CVD_READS.some((c) => c.value === b.cvdRead),
      "Invalid CVD read.",
    );
    set.cvdRead = b.cvdRead as string;
  }
  if (b.alertsSet !== undefined) {
    requireValue(typeof b.alertsSet === "boolean", "Invalid value.");
    set.alertsSet = b.alertsSet;
  }
  if (b.levels !== undefined) {
    requireValue(validLevels(b.levels), "Invalid levels.");
    set.levelsJson = JSON.stringify(b.levels.map(normalizeLevel));
  }
  if (b.reactions !== undefined) {
    requireValue(validReactions(b.reactions), "Invalid reactions.");
    set.reactionsJson = JSON.stringify(b.reactions);
  }
  if (b.outcomeReason !== undefined) {
    requireValue(text(b.outcomeReason, 2000), "Reason is too long.");
    set.outcomeReason = b.outcomeReason;
  }
  return set;
}

/** "Finish plan" (WB-07): the six required fields, as the plan will be once `set` is saved. */
export function requireFinishable(row: Row, set: Partial<typeof tradePlans.$inferInsert>) {
  const next = { ...row, ...set };
  const problems = finishProblems({
    symbol: next.symbol,
    direction: next.direction,
    entry: next.entry ?? null,
    stop: next.stop ?? null,
    invalidation: next.invalidation ?? "",
    thesis: next.thesis ?? "",
    scenarios: safeJsonParse<Scenario[]>(next.scenariosJson ?? "[]", []),
  });
  requireValue(problems.length === 0, `Finish needs: ${problems.join("; ")}.`);
}

/** The symbols of a batch: 1 to 10, trimmed, upper case, no duplicates. */
export function batchSymbols(value: unknown): string[] {
  requireValue(
    Array.isArray(value) && value.length > 0 && value.every((v) => text(v, 40)),
    "Enter 1 to 10 symbols.",
  );
  const symbols = [...new Set((value as string[]).map((v) => v.trim().toUpperCase()))].filter(
    Boolean,
  );
  requireValue(symbols.length >= 1 && symbols.length <= 10, "Enter 1 to 10 symbols.");
  return symbols;
}

const tradeColumns = {
  key: trades.key,
  symbol: trades.symbol,
  direction: trades.direction,
  status: trades.status,
  openedAt: trades.openedAt,
  avgEntry: trades.avgEntry,
  avgExit: trades.avgExit,
  quantity: trades.quantity,
  netPnl: trades.netPnl,
  stopLoss: trades.stopLoss,
};

export const linkedTrade = (key: string | null) =>
  key ? (db.select(tradeColumns).from(trades).where(eq(trades.key, key)).get() ?? null) : null;

/** Real trades opened from a day before the plan to a week after it, same account if set. */
export function candidateTrades(plan: Row) {
  const at = Date.parse(plan.plannedAt);
  const range = and(
    gte(trades.openedAt, new Date(at - 86_400_000).toISOString()),
    lte(trades.openedAt, new Date(at + 7 * 86_400_000).toISOString()),
  );
  return db
    .select(tradeColumns)
    .from(trades)
    .where(plan.accountId ? and(range, eq(trades.accountId, plan.accountId)) : range)
    .orderBy(trades.openedAt)
    .limit(50)
    .all();
}

export const deletePlanAttachments = (id: string) =>
  db
    .delete(attachments)
    .where(and(eq(attachments.ownerType, PLAN_ATTACHMENT), eq(attachments.ownerId, id)))
    .run();
