import { and, desc, eq, sql } from "drizzle-orm";
import { assetOutlooks, db, marketEvents } from "@/db";
import {
  assetsFor,
  customAsset,
  OTHER_KEY,
  type Horizon,
  type OutlookAsset,
} from "@/lib/outlook-assets";
import { isPairKey, STATE_LISTS } from "@/lib/market-rules";
import { safeJsonParse } from "@/lib/safe-json";
import { getSetting, setSetting } from "./settings";
import { requireValue } from "./api";
import { newId, nowIso } from "./ids";
import { finite, stringList, text } from "./validation";

const PERIOD_SHAPE: Record<Horizon, RegExp> = {
  daily: /^\d{4}-\d{2}-\d{2}$/,
  weekly: /^\d{4}-W\d{2}$/,
};
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** The context note for one asset and period, created on first open. */
export function getOrCreateOutlook(asset: string, horizon: Horizon, period: string) {
  requireValue(
    asset === OTHER_KEY ||
      assetsFor(horizon, getCustomAssets()).some((a) => a.key === asset) ||
      (horizon === "weekly" && isPairKey(asset)),
    "Unknown asset.",
  );
  requireValue(PERIOD_SHAPE[horizon].test(period), "Invalid period.");
  const where = and(
    eq(assetOutlooks.asset, asset),
    eq(assetOutlooks.horizon, horizon),
    eq(assetOutlooks.period, period),
  );
  const found = db.select().from(assetOutlooks).where(where).get();
  if (found) return found;
  const now = nowIso();
  const row = {
    id: newId(),
    asset,
    horizon,
    period,
    context: "",
    marketPhase: "",
    bigHigh: null,
    bigLow: null,
    innerHigh: null,
    innerLow: null,
    readJson: "[]",
    validUntil: "",
    invalidationJson: "[]",
    entryZone: "",
    state: "",
    keyLevel: null,
    wyckoffPhase: "",
    backInsideRange: false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(assetOutlooks).values(row).run();
  return row;
}

/** The outlook as the page reads it: lists parsed, nothing else added. */
export function outlookView(row: typeof assetOutlooks.$inferSelect) {
  return {
    id: row.id,
    asset: row.asset,
    horizon: row.horizon,
    period: row.period,
    context: row.context,
    marketPhase: row.marketPhase,
    bigHigh: row.bigHigh,
    bigLow: row.bigLow,
    innerHigh: row.innerHigh,
    innerLow: row.innerLow,
    read: safeJsonParse<string[]>(row.readJson, []),
    validUntil: row.validUntil,
    invalidation: safeJsonParse<string[]>(row.invalidationJson, []),
    entryZone: row.entryZone,
    state: row.state,
    keyLevel: row.keyLevel,
    wyckoffPhase: row.wyckoffPhase,
    backInsideRange: row.backInsideRange,
  };
}

const RANGE_KEYS = ["bigHigh", "bigLow", "innerHigh", "innerLow", "keyLevel"] as const;
const LIST_KEYS = [
  ["read", "readJson"],
  ["invalidation", "invalidationJson"],
] as const;

/**
 * The WB-25, WB-33 and WB-42 fields present in `b`, validated. `state` must come from the fixed
 * list of the outlook's asset; numbers are finite or null.
 */
export function structureValues(b: Record<string, unknown>, asset: string) {
  const set: Partial<typeof assetOutlooks.$inferInsert> = {};
  for (const key of RANGE_KEYS) {
    if (b[key] === undefined) continue;
    requireValue(b[key] === null || (finite(b[key]) && Math.abs(b[key]) < 1e12), `Invalid ${key}.`);
    set[key] = b[key] as number | null;
  }
  for (const [key, column] of LIST_KEYS) {
    if (b[key] === undefined) continue;
    requireValue(stringList(b[key], 20, 400), `Invalid ${key}.`);
    set[column] = JSON.stringify((b[key] as string[]).map((line) => line.trim()).filter(Boolean));
  }
  for (const [key, max] of [
    ["validUntil", 400],
    ["entryZone", 1000],
  ] as const) {
    if (b[key] === undefined) continue;
    requireValue(text(b[key], max), `${key} is too long.`);
    set[key] = (b[key] as string).trim();
  }
  if (b.state !== undefined) {
    requireValue(
      b.state === "" ||
        (asset !== "WYCKOFF" && (STATE_LISTS[asset] ?? []).some((s) => s.id === b.state)),
      "That state is not in the list for this asset.",
    );
    set.state = b.state as string;
  }
  if (b.wyckoffPhase !== undefined) {
    requireValue(
      b.wyckoffPhase === "" || (STATE_LISTS.WYCKOFF ?? []).some((s) => s.id === b.wyckoffPhase),
      "Invalid Wyckoff phase.",
    );
    set.wyckoffPhase = b.wyckoffPhase as string;
  }
  if (b.backInsideRange !== undefined) {
    requireValue(typeof b.backInsideRange === "boolean", "Invalid range flag.");
    set.backInsideRange = b.backInsideRange as boolean;
  }
  return set;
}

/** Validates the event fields present in `b`; `name` and `date` are required on create. */
export function eventValues(b: Record<string, unknown>) {
  const set: Partial<typeof marketEvents.$inferInsert> = {};
  if (b.name !== undefined) {
    requireValue(
      typeof b.name === "string" && b.name.trim() && b.name.length <= 200,
      "Enter an event name.",
    );
    set.name = b.name.trim();
  }
  if (b.date !== undefined) {
    requireValue(typeof b.date === "string" && DATE_SHAPE.test(b.date), "Invalid date.");
    set.date = b.date;
  }
  for (const key of ["expectation", "reaction"] as const) {
    const value = b[key];
    if (value !== undefined) {
      requireValue(typeof value === "string" && value.length <= 2000, `${key} is too long.`);
      set[key] = value;
    }
  }
  return set;
}

/** Newest event first; `q` is a case-insensitive substring of the name. */
export function listEvents(q = "") {
  const needle = q.trim();
  const query = db.select().from(marketEvents);
  return (
    needle ? query.where(sql`instr(lower(${marketEvents.name}), lower(${needle})) > 0`) : query
  )
    .orderBy(desc(marketEvents.date), desc(marketEvents.createdAt))
    .all();
}

/** The assets the trader added next to the built-in list. */
export const getCustomAssets = (): OutlookAsset[] => {
  const raw = getSetting("outlookAssets");
  return raw ? (JSON.parse(raw) as OutlookAsset[]) : [];
};

/** Replaces the trader's own assets; each is `{ label, aliases }` (aliases comma-separated). */
export function saveCustomAssets(input: unknown): OutlookAsset[] {
  requireValue(Array.isArray(input) && input.length <= 60, "Invalid assets.");
  const saved: OutlookAsset[] = [];
  for (const item of input as { label?: unknown; aliases?: unknown }[]) {
    const asset = customAsset(
      typeof item?.label === "string" ? item.label : "",
      Array.isArray(item?.aliases) ? item.aliases.join(",") : String(item?.aliases ?? ""),
      saved,
    );
    requireValue(asset, "Each asset needs a new, unique name.");
    saved.push(asset!);
  }
  setSetting("outlookAssets", JSON.stringify(saved));
  return saved;
}
