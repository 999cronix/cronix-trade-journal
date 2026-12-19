/**
 * Pure rules of the plan editor (WB-07 to WB-14, B-100, B-102, B-118, B-130): the six required
 * fields, the range location, extension targets, confluence categories, level zones, the
 * management and reaction fields. Everything here only describes or warns; the one hard rule is
 * "Finish plan" with the required fields. No DB and no React, so the editor, the API and the
 * tests share it.
 */
import { rangePosition } from "./outlook-structure";
import { safeJsonParse } from "./safe-json";
import type { PlanStep, PlanTarget } from "./plan-lists";
import type { Contingency } from "./rulebook";
import type { Scenario } from "./trade-plan";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const optText = (v: unknown, max: number) =>
  v === undefined || (typeof v === "string" && v.length <= max);
const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
/** 1.4 -> "1.4", 2 -> "2.0", 1.666 -> "1.67". */
const fmtR = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(round(n, 2)));

// ---------- WB-07 required fields ----------

export type RequiredKey = "symbol" | "direction" | "entry" | "stop" | "invalidation" | "thesis";
export const REQUIRED_LABEL: Record<RequiredKey, string> = {
  symbol: "Asset",
  direction: "Direction",
  entry: "Entry",
  stop: "Stop",
  invalidation: "Invalidation: the idea is wrong if…",
  thesis: "Why this trade, in one sentence",
};
const REQUIRED_ORDER: RequiredKey[] = [
  "symbol",
  "direction",
  "entry",
  "stop",
  "invalidation",
  "thesis",
];

export interface RequiredFacts {
  symbol: string;
  direction: string;
  entry: number | null;
  stop: number | null;
  invalidation: string;
  thesis: string;
}

/** The required fields that are still empty, in editor order. */
export function missingRequired(p: RequiredFacts): RequiredKey[] {
  const empty: Record<RequiredKey, boolean> = {
    symbol: !p.symbol.trim(),
    direction: p.direction !== "long" && p.direction !== "short",
    entry: p.entry === null,
    stop: p.stop === null,
    invalidation: !p.invalidation.trim(),
    thesis: !p.thesis.trim(),
  };
  return REQUIRED_ORDER.filter((k) => empty[k]);
}

export const WHY_MAX = 160;

/** "Shorten to one sentence" for a why of more than 160 characters or more than one sentence. */
export function whyHint(thesis: string): string | null {
  const text = thesis.trim();
  if (!text) return null;
  const sentences = text.split(/[.!?]+\s+(?=\S)/).length;
  return text.length > WHY_MAX || sentences > 1 ? "Shorten to one sentence" : null;
}

/** Indexes of the PO3 / SFP scenarios that lack the "No reclaim, no trade" gate (B-130). */
export function reclaimGaps(scenarios: Scenario[]): number[] {
  return scenarios.flatMap((s, i) =>
    /\b(PO3|SFP)\b/i.test(s.label ?? "") && s.reclaim_required !== true ? [i] : [],
  );
}

/** What blocks "Finish plan": the six fields and the reclaim gate, as sentences naming each one. */
export function finishProblems(p: RequiredFacts & { scenarios: Scenario[] }): string[] {
  const out: string[] = missingRequired(p).map((k) => REQUIRED_LABEL[k]);
  for (const i of reclaimGaps(p.scenarios))
    out.push(`Scenario ${i + 1} needs the "No reclaim, no trade" tick`);
  return out;
}

// ---------- B-130 three-scenario intraday template ----------

export const INTRADAY_TEMPLATE: Scenario[] = [
  {
    label: "Primary local manipulation long (PO3)",
    if: "Range context (2d+), price manipulates below the Monday low / local low and reclaims on the 5m with strength",
    then: "Long after the reclaim. No reclaim, no trade.",
    reclaim_required: true,
  },
  {
    label: "Deeper backup long if scenario 1 fails (PWL SFP)",
    if: "PO3 fails and price keeps bleeding to the Previous Weekly Low (PWL) + .786 + prior SMT zone; trigger: sweep and candle close back above PWL",
    then: "Long after the close back above PWL. No reclaim, no trade.",
    reclaim_required: true,
  },
  {
    label: "Opposing short at highs",
    if: "Sweep of the current range highs (SFP), or a push into the Previous High + 2W VAH zone where sellers defend",
    then: "Short after the rejection at the zone, stop above the sweep.",
  },
];

// ---------- WB-08 range location ----------

export interface RangeNote {
  tone: "warn" | "muted";
  text: string;
}

/** Where the entry sits in the plan's range and what that says about the direction. */
export function rangeCheck(i: {
  direction: "long" | "short";
  entry: number | null;
  high: number | null;
  low: number | null;
  eqBand: [number, number];
}): { pos: number; label: string; notes: RangeNote[] } | null {
  const percent = rangePosition(i.entry, i.high, i.low);
  if (percent === null) return null;
  const pos = percent / 100;
  const [eqLow, eqHigh] = i.eqBand;
  const equilibrium = pos >= eqLow && pos <= eqHigh;
  const zone =
    pos > 0.75
      ? "Deep premium"
      : pos < 0.25
        ? "Deep discount"
        : equilibrium
          ? "Equilibrium"
          : pos > eqHigh
            ? "Premium"
            : "Discount";
  const notes: RangeNote[] = [];
  if (i.direction === "long" && pos > 0.75)
    notes.push({ tone: "warn", text: "Long in deep premium: no new longs by your rule" });
  else if (i.direction === "short" && pos < 0.25)
    notes.push({ tone: "warn", text: "Short in deep discount: no new shorts by your rule" });
  else if (equilibrium) notes.push({ tone: "muted", text: "Equilibrium: observe, plan." });
  else if (i.direction === "long" && pos > eqHigh)
    notes.push({ tone: "muted", text: "Long above the middle" });
  else if (i.direction === "short" && pos < eqLow)
    notes.push({ tone: "muted", text: "Short below the middle" });
  return { pos, label: `Entry at ${Math.round(percent)}% of range (${zone})`, notes };
}

// ---------- WB-09 targets ----------

export const EXTENSION_LEVELS = [-1, -2, -2.5, 1.236, 1.414, 1.618];

/** Price(L) = p0 + L x (p1 - p0). Short: p0 = displaced pivot low, p1 = high of the impulse. */
export const extensionPrice = (p0: number, p1: number, level: number) =>
  round(p0 + level * (p1 - p0), 8);

/** |target - entry| / |entry - stop|; null when the stop sits on the entry. */
export function targetR(entry: number, stop: number, price: number): number | null {
  const risk = Math.abs(entry - stop);
  return risk > 0 ? Math.abs(price - entry) / risk : null;
}

export function minRrHint(rr: number | null, min: number | null): string | null {
  if (rr === null || min === null || rr >= min) return null;
  return `R:R ${fmtR(rr)} is below your minimum ${fmtR(min)}`;
}

export function shareHint(targets: PlanTarget[]): string | null {
  const total = targets.reduce((sum, t) => sum + (t.closePct ?? 0), 0);
  return total > 100 ? `Shares add up to ${round(total, 2)}%, at most 100` : null;
}

// ---------- WB-10 / B-100 confluences ----------

export type Confluence = string | { cat: string; note?: string };

export interface Lens {
  cat: string;
  label: string;
}
const CORE: Lens[] = [
  { cat: "Fibs", label: "Fibs" },
  { cat: "Key S/R", label: "Key S/R" },
  { cat: "Liquidity", label: "Liquidity" },
  { cat: "FVG", label: "FVG" },
  { cat: "POI", label: "POI (pMH/pML/pWH/pWL)" },
  { cat: "Trendline", label: "Trendline" },
  { cat: "Channels", label: "Channels" },
  { cat: "Volume Profile", label: "Volume Profile" },
  { cat: "CVD", label: "CVD" },
];
const TIME: Lens = { cat: "Time", label: "Time (kill zone / session open)" };
export const EXTRA_LENSES: Lens[] = [
  { cat: "VWAP", label: "VWAP" },
  { cat: "Gann quarters", label: "Gann quarters" },
  { cat: "Corrective / impulsive move", label: "Corrective / impulsive move" },
  { cat: "Order block", label: "Order block" },
];

/** Core lenses; on a day trade Time comes first, on a weekly plan it comes last. */
export const coreLenses = (horizon: "daily" | "weekly"): Lens[] =>
  horizon === "daily" ? [TIME, ...CORE] : [...CORE, TIME];

export const NOTE_PLACEHOLDER: Record<string, string> = {
  "Key S/R": "Who is trapped here, and where do they exit? (032 p. 5)",
  FVG: "Fresh or already tapped? Who is trapped here, and where do they exit? (032 p. 5, 036 p. 4)",
  "Gann quarters": "0.75 supply = aim for shorts; wait for 0.25 range low for longs (036 p. 2)",
};

const validConfluence = (c: unknown): c is Confluence =>
  (typeof c === "string" && c.trim() !== "" && c.length <= 80) ||
  (isRecord(c) &&
    typeof c.cat === "string" &&
    c.cat.trim() !== "" &&
    c.cat.length <= 40 &&
    optText(c.note, 300));

export const validConfluences = (v: unknown): v is Confluence[] =>
  Array.isArray(v) && v.length <= 100 && v.every(validConfluence);

/** The stored list; entries of the old plain-text kind stay as they are. */
export function parseConfluences(json: string): Confluence[] {
  const list = safeJsonParse<unknown>(json, []);
  return Array.isArray(list) ? list.filter(validConfluence) : [];
}

export const confluenceLabel = (c: Confluence): string =>
  typeof c === "string" ? c : c.note?.trim() ? `${c.cat}: ${c.note.trim()}` : c.cat;

/** Number of distinct categories; old text entries have none and do not count. */
export const confluenceCount = (items: Confluence[]): number =>
  new Set(items.flatMap((c) => (typeof c === "string" ? [] : [c.cat]))).size;

export function confluenceHints(items: Confluence[], horizon: "daily" | "weekly"): string[] {
  const hints: string[] = [];
  if (confluenceCount(items) < 2) hints.push("Fewer than 2 independent confluences");
  const hasTime = items.some((c) => typeof c !== "string" && c.cat === TIME.cat);
  if (horizon === "daily" && !hasTime)
    hints.push("Day trade without a kill zone / session open lens");
  return hints;
}

// ---------- WB-10 levels (zones, 032 p. 3) ----------

export interface PlanLevel {
  label: string;
  price?: number;
  /** Upper edge of a zone; absent for a single price. */
  priceTo?: number;
  note?: string;
}

export const LEVEL_LABELS = [
  "PDH",
  "PDL",
  "PWH",
  "PWL",
  "PMH",
  "PML",
  "pQH",
  "pQL",
  "POC",
  "VAH",
  "VAL",
  "EQL",
  "EQH",
  "0.618",
  "0.786",
  "Range low",
  "Range high",
  "Sweep low",
  "Pivot high",
  "nPOC",
  "Flat bottom",
  "Flat top",
  "Gann 0.75",
  "Gann 0.5",
  "Gann 0.25",
];

export const validLevels = (v: unknown): v is PlanLevel[] =>
  Array.isArray(v) &&
  v.length <= 30 &&
  v.every(
    (l) =>
      isRecord(l) &&
      typeof l.label === "string" &&
      l.label.length <= 40 &&
      (l.price === undefined || finite(l.price)) &&
      (l.priceTo === undefined || finite(l.priceTo)) &&
      optText(l.note, 300),
  );

/** The smaller value is the lower edge, whichever way it was typed. */
export function normalizeLevel(l: PlanLevel): PlanLevel {
  if (l.price !== undefined && l.priceTo !== undefined && l.priceTo < l.price)
    return { ...l, price: l.priceTo, priceTo: l.price };
  return l;
}

export function levelText(l: PlanLevel): string {
  const n = normalizeLevel(l);
  if (n.price === undefined) return "";
  return n.priceTo === undefined ? String(n.price) : `${n.price}–${n.priceTo}`;
}

/** Distance to the nearest edge; 0 inside a zone; null for a level without a price. */
export function levelDistance(l: PlanLevel, ref: number): number | null {
  const n = normalizeLevel(l);
  if (n.price === undefined) return null;
  const high = n.priceTo ?? n.price;
  if (ref >= n.price && ref <= high) return 0;
  return ref < n.price ? n.price - ref : ref - high;
}

/** Levels with a price, nearest to `ref` first; a level that is only the stop is left out. */
export function sortLevels(levels: PlanLevel[], ref: number, stop: number | null): PlanLevel[] {
  return levels
    .map(normalizeLevel)
    .filter((l) => l.price !== undefined && !(l.priceTo === undefined && l.price === stop))
    .map((l) => ({ l, d: levelDistance(l, ref) ?? Infinity }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.l);
}

/** WB-42: the three levels that stack as resistance after a fall back into the old range. */
export const RESISTANCE_CLUSTER = [".236 Fib", "Prev range high", "Prev range POC"];

// ---------- WB-11 management steps ----------

export const noExitTrigger = (steps: PlanStep[], management: string): boolean =>
  steps.length === 0 && !management.trim();

/** The first "add allowed after profit of (R)" step, for WB-17 question 2. */
export function addAllowedR(steps: PlanStep[]): number | null {
  const s = steps.find((x) => x.action === "add_allowed" && x.r !== undefined);
  return s?.r ?? null;
}

/** Profit in R at the add price against what the plan allows; only a note, never a gate. */
export function addAfterRCheck(i: {
  direction: "long" | "short";
  avgEntry: number;
  stop: number | null;
  addPrice: number | null;
  requiredR: number;
}): { currentR: number | null; ok: boolean | null } {
  if (i.addPrice === null || i.stop === null || i.avgEntry === i.stop)
    return { currentR: null, ok: null };
  const sign = i.direction === "long" ? 1 : -1;
  const currentR = round(((i.addPrice - i.avgEntry) * sign) / Math.abs(i.avgEntry - i.stop), 2);
  return { currentR, ok: currentR >= i.requiredR };
}

// ---------- WB-12 / B-102 reactions ----------

export const REACTION_KEYS = ["plus4r", "missed", "against", "over_risked", "stop_taken"] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];
export type Reactions = Partial<Record<ReactionKey, string>>;
export const REACTION_PROMPT: Record<ReactionKey, string> = {
  plus4r: "If it runs +4R and pulls back, I will…",
  missed: "If price runs without me, I will…",
  against: "If price moves hard against me before my stop, I will…",
  over_risked: "If I realize mid-trade that I over-risked, I will…",
  stop_taken: "If my stop gets taken and price keeps going against me, I will…",
};
export const REACTION_MAX = 200;

export const validReactions = (v: unknown): v is Reactions =>
  isRecord(v) &&
  Object.entries(v).every(
    ([k, text]) =>
      (REACTION_KEYS as readonly string[]).includes(k) &&
      typeof text === "string" &&
      text.length <= REACTION_MAX,
  );

const REACTION_MATCH: [ReactionKey, RegExp][] = [
  ["over_risked", /over-?risk/i],
  ["stop_taken", /stop\b.*\b(taken|hit)|stopped out/i],
  ["plus4r", /\+\s*4\s*R|pulls?\s*back/i],
  ["missed", /without me|missed/i],
  ["against", /against me/i],
];

/** Copies the written if-then rules of the rulebook into the empty reaction fields. */
export function reactionsFromRulebook(contingencies: Contingency[], current: Reactions): Reactions {
  const out: Reactions = { ...current };
  for (const c of contingencies) {
    const rule = c.rule.trim();
    const key = rule ? REACTION_MATCH.find(([, re]) => re.test(c.prompt))?.[0] : undefined;
    if (key && !out[key]?.trim()) out[key] = rule.slice(0, REACTION_MAX);
  }
  return out;
}

// ---------- WB-13 / WB-14 / B-118 ----------

export const ORDER_TYPES = [
  { value: "market", label: "Market" },
  { value: "limit", label: "Limit" },
  { value: "stop_limit", label: "Stop-limit" },
  { value: "oco", label: "OCO" },
];

/** A finished plan without alerts for more than an hour: only a reminder. */
export function alertsHint(i: {
  readyAt: string | null;
  alertsSet: boolean;
  status: string;
  now: number;
}): boolean {
  if (!i.readyAt || i.alertsSet || i.status !== "planned") return false;
  const at = Date.parse(i.readyAt);
  return Number.isFinite(at) && i.now - at > 3_600_000;
}

export const CVD_READS = [
  {
    value: "upside_failure",
    label: "Upside failure",
    means: "price pushes up, CVD does not follow",
  },
  { value: "upside_capped", label: "Upside capped", means: "CVD rises, price cannot move up" },
  {
    value: "downside_failure",
    label: "Downside failure",
    means: "price pushes down, CVD does not follow",
  },
  { value: "downside_defended", label: "Downside defended", means: "CVD falls, price holds" },
];

export function cvdHint(direction: "long" | "short", read: string): string | null {
  const against =
    direction === "long"
      ? read === "upside_failure" || read === "upside_capped"
      : read === "downside_failure" || read === "downside_defended";
  return against ? `CVD read points against your ${direction}` : null;
}

export function limitIntoMarkdown(i: {
  orderType: string;
  direction: "long" | "short";
  phase: string | undefined;
}): string | null {
  return i.orderType === "limit" && i.direction === "long" && i.phase === "markdown"
    ? "Stefan's rule (031 p. 5): Do not place blind limit longs into a potential HTF displacement — wait for LTF reaction/reclaim."
    : null;
}

// ---------- B-102 focus setup ----------

export function focusHint(
  playbooks: { id: string; name: string; isFocusSetup?: boolean }[],
  playbookId: string | null,
): string | null {
  const focus = playbooks.find((p) => p.isFocusSetup);
  if (!focus || focus.id === playbookId) return null;
  const used = playbooks.find((p) => p.id === playbookId);
  return `Your focus setup is ${focus.name}. This plan ${used ? `uses ${used.name}` : "has no strategy"}.`;
}

// ---------- batch creation ----------

/** The leading assets of the outlook, as plan symbols. */
export const TOP_WATCHLIST = [
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "DOGE",
  "SUI",
  "HYPE",
  "TAO",
  "NEAR",
  "ONDO",
];

/** "btc, eth SOL" -> ["BTC", "ETH", "SOL"]: split on blanks, commas, semicolons and lines. */
export const parseSymbolList = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  ),
];
