/**
 * The rulebook: the one place for the trader's standing rules (risk cap, drawdown line, open
 * risk, size-reduction windows, if-then rules). Stored as one JSON value under the `rulebook`
 * setting, read and written through `server/rulebook.ts`. Everything here is pure and free of
 * DB and React imports, so the API, the pages and the tests share it. All defaults are
 * proposals: Felix edits them on /rules.
 */
import type { BreakerLimits } from "./circuit-breaker";

export interface RiskCapChange {
  date: string;
  from: number;
  to: number;
  reason: string;
}
export interface RuleGroup {
  id: string;
  name: string;
  /** Symbol roots; "BTC" matches BTCUSDT, "NQ" matches NQ and NQZ6. */
  symbols: string[];
}
export interface Contingency {
  prompt: string;
  rule: string;
}
export const TIMEFRAME_CHIPS = ["1m-15m", "1h-4h", "1D+"] as const;

export interface Rulebook {
  v: 1;
  // WB-01
  maxRiskPct: number;
  learning: boolean;
  learningRiskPct: number;
  reducedRiskPct: number;
  mode: "warn" | "block";
  // WB-02
  riskCapHistory: RiskCapChange[];
  raiseGate: { months: number; on: boolean; baseRiskPct: number; need: number; sinceDate: string };
  // WB-03
  maxDrawdownPct: number | null;
  drawdownReaction: string;
  // WB-04
  maxOpenRiskPct: number;
  maxPositions: number;
  groupRiskPct: number | null;
  groups: RuleGroup[];
  // WB-05 (streak, maxTrades and dailyLoss are the circuit breaker limits)
  streak: number;
  maxTrades: number | null;
  dailyLoss: number | null;
  cutPct: number;
  windowTrades: number;
  bigWeekR: number | null;
  bigWeekSizePct: number;
  /** WB-05: smaller size while the win rate of the last decided trades is low (036 p. 1) */
  lowWrWindow: { enabled: boolean; lookbackTrades: number; minWrPct: number; cutPct: number };
  // WB-06
  contingencies: Contingency[];
  weekGainTriggerPct: number | null;
  // read by later packages (WB-09, 18, 19, 24, 23, 32, 08)
  minRr: { crypto: number | null; futures: number | null; gold: number | null };
  stopoutBufferMin: number;
  eqChip: boolean;
  eventDay: { sizeFactor: number; noAnnouncementCandle: boolean };
  waitedTargetPct: number;
  sampleMin: number;
  eqBand: [number, number];
  notesForAi: string;
  // B-103
  lifeFit: {
    screenHours: number | null;
    allowedTfs: (typeof TIMEFRAME_CHIPS)[number][];
    noTradeNote: string;
  };
}

export const CONTINGENCY_PROMPTS = {
  weekGain: "I am up 15% and price pulls back, I will…",
  streakLoss: "After 3 losses in a row, I will…",
  correlated: "Positions that move together (e.g. BTC short and alt long), I will…",
} as const;
export type ContingencyKey = keyof typeof CONTINGENCY_PROMPTS;

export const DEFAULT_GROUPS: RuleGroup[] = [
  {
    id: "crypto",
    name: "Crypto",
    symbols: ["BTC", "ETH", "SOL", "XRP", "ADA", "DOGE", "BNB", "LTC", "AVAX", "LINK", "DOT"],
  },
  {
    id: "indices",
    name: "Indices",
    symbols: [
      "NQ",
      "ES",
      "MNQ",
      "MES",
      "YM",
      "MYM",
      "RTY",
      "M2K",
      "US100",
      "US500",
      "US30",
      "NAS100",
      "SPX",
      "NDX",
    ],
  },
  { id: "gold", name: "Gold", symbols: ["GC", "MGC", "XAU"] },
];

export function defaultRulebook(legacy?: Partial<BreakerLimits> | null): Rulebook {
  return {
    v: 1,
    maxRiskPct: 1,
    learning: false,
    learningRiskPct: 0.5,
    reducedRiskPct: 0.5,
    mode: "block",
    riskCapHistory: [],
    raiseGate: { months: 6, on: false, baseRiskPct: 1, need: 50, sinceDate: "" },
    maxDrawdownPct: null,
    drawdownReaction: "",
    maxOpenRiskPct: 5,
    maxPositions: 3,
    groupRiskPct: null,
    groups: DEFAULT_GROUPS.map((g) => ({ ...g, symbols: [...g.symbols] })),
    streak: legacy?.streak ?? 3,
    maxTrades: legacy?.maxTrades === undefined ? 3 : legacy.maxTrades,
    dailyLoss: legacy?.dailyLoss ?? null,
    cutPct: 50,
    windowTrades: 2,
    bigWeekR: null,
    bigWeekSizePct: 50,
    lowWrWindow: { enabled: false, lookbackTrades: 10, minWrPct: 35, cutPct: 50 },
    contingencies: Object.values(CONTINGENCY_PROMPTS).map((prompt) => ({ prompt, rule: "" })),
    weekGainTriggerPct: null,
    minRr: { crypto: 2, futures: null, gold: null },
    stopoutBufferMin: 15,
    eqChip: false,
    eventDay: { sizeFactor: 0.5, noAnnouncementCandle: true },
    waitedTargetPct: 70,
    sampleMin: 50,
    eqBand: [0.45, 0.55],
    notesForAi: "",
    lifeFit: { screenHours: null, allowedTfs: [], noTradeNote: "" },
  };
}

// ---------- validation ----------

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const isInt = (v: unknown, min: number, max: number): v is number =>
  inRange(v, min, max) && Number.isInteger(v);
const shortText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Merges the fields present in `raw` onto `base`. Invalid fields keep the base value and are
 * listed in `errors`; unknown keys are dropped. Reading uses `value` and ignores `errors`, a PUT
 * rejects when there are any.
 */
export function sanitizeRulebook(
  raw: unknown,
  base: Rulebook,
): { value: Rulebook; errors: string[] } {
  const value: Rulebook = structuredClone(base);
  const errors: string[] = [];
  if (!isObject(raw)) return { value, errors: ["Invalid rulebook."] };
  const has = (k: string) => raw[k] !== undefined;
  const bad = (k: string, hint: string) => errors.push(`${k}: ${hint}`);

  const pct = (k: "maxRiskPct" | "learningRiskPct" | "reducedRiskPct") => {
    if (!has(k)) return;
    if (inRange(raw[k], 0.1, 5)) value[k] = raw[k];
    else bad(k, "0.1 to 5.");
  };
  pct("maxRiskPct");
  pct("learningRiskPct");
  pct("reducedRiskPct");
  for (const k of ["learning", "eqChip"] as const)
    if (has(k)) {
      if (typeof raw[k] === "boolean") value[k] = raw[k];
      else bad(k, "true or false.");
    }
  if (has("mode")) {
    if (raw.mode === "warn" || raw.mode === "block") value.mode = raw.mode;
    else bad("mode", "warn or block.");
  }
  if (has("riskCapHistory")) {
    const h = raw.riskCapHistory;
    if (
      Array.isArray(h) &&
      h.length <= 200 &&
      h.every(
        (e) =>
          isObject(e) &&
          shortText(e.date, 10) &&
          inRange(e.from, 0.1, 5) &&
          inRange(e.to, 0.1, 5) &&
          shortText(e.reason, 500),
      )
    )
      value.riskCapHistory = (h as RiskCapChange[]).map(({ date, from, to, reason }) => ({
        date,
        from,
        to,
        reason,
      }));
    else bad("riskCapHistory", "invalid entries.");
  }
  if (has("raiseGate")) {
    const g = raw.raiseGate;
    if (
      isObject(g) &&
      isInt(g.months, 1, 60) &&
      typeof g.on === "boolean" &&
      inRange(g.baseRiskPct, 0.1, 5) &&
      isInt(g.need, 1, 1000) &&
      typeof g.sinceDate === "string" &&
      (g.sinceDate === "" || DATE.test(g.sinceDate))
    )
      value.raiseGate = {
        months: g.months,
        on: g.on,
        baseRiskPct: g.baseRiskPct,
        need: g.need,
        sinceDate: g.sinceDate,
      };
    else bad("raiseGate", "invalid values.");
  }
  if (has("maxDrawdownPct")) {
    if (raw.maxDrawdownPct === null || inRange(raw.maxDrawdownPct, 1, 50))
      value.maxDrawdownPct = raw.maxDrawdownPct;
    else bad("maxDrawdownPct", "1 to 50 or empty.");
  }
  if (has("drawdownReaction")) {
    if (shortText(raw.drawdownReaction, 300)) value.drawdownReaction = raw.drawdownReaction;
    else bad("drawdownReaction", "at most 300 characters.");
  }
  if (has("maxOpenRiskPct")) {
    if (inRange(raw.maxOpenRiskPct, 0.1, 100)) value.maxOpenRiskPct = raw.maxOpenRiskPct;
    else bad("maxOpenRiskPct", "0.1 to 100.");
  }
  if (has("maxPositions")) {
    if (isInt(raw.maxPositions, 1, 10)) value.maxPositions = raw.maxPositions;
    else bad("maxPositions", "1 to 10.");
  }
  if (has("groupRiskPct")) {
    if (raw.groupRiskPct === null || inRange(raw.groupRiskPct, 0.1, 100))
      value.groupRiskPct = raw.groupRiskPct;
    else bad("groupRiskPct", "0.1 to 100 or empty.");
  }
  if (has("groups")) {
    const gs = raw.groups;
    if (
      Array.isArray(gs) &&
      gs.length <= 10 &&
      gs.every(
        (g) =>
          isObject(g) &&
          shortText(g.id, 30) &&
          shortText(g.name, 30) &&
          Array.isArray(g.symbols) &&
          g.symbols.length <= 40 &&
          g.symbols.every((s) => shortText(s, 12) && /^[A-Za-z0-9]{1,12}$/.test(String(s).trim())),
      )
    )
      value.groups = (gs as RuleGroup[]).map((g) => ({
        id: g.id,
        name: g.name,
        symbols: g.symbols.map((s) => s.trim().toUpperCase()).filter(Boolean),
      }));
    else bad("groups", "at most 10 groups with short names and symbols.");
  }
  if (has("streak")) {
    if (isInt(raw.streak, 2, 20)) value.streak = raw.streak;
    else bad("streak", "2 to 20.");
  }
  if (has("maxTrades")) {
    if (raw.maxTrades === null || isInt(raw.maxTrades, 1, 1e6)) value.maxTrades = raw.maxTrades;
    else bad("maxTrades", "a positive whole number or empty.");
  }
  if (has("dailyLoss")) {
    if (raw.dailyLoss === null || (inRange(raw.dailyLoss, 0, 1e9) && raw.dailyLoss > 0))
      value.dailyLoss = raw.dailyLoss;
    else bad("dailyLoss", "a positive amount or empty.");
  }
  if (has("cutPct")) {
    if (inRange(raw.cutPct, 25, 75)) value.cutPct = raw.cutPct;
    else bad("cutPct", "25 to 75.");
  }
  if (has("windowTrades")) {
    if (isInt(raw.windowTrades, 1, 5)) value.windowTrades = raw.windowTrades;
    else bad("windowTrades", "1 to 5.");
  }
  if (has("bigWeekR")) {
    if (raw.bigWeekR === null || (inRange(raw.bigWeekR, 0, 1000) && raw.bigWeekR > 0))
      value.bigWeekR = raw.bigWeekR;
    else bad("bigWeekR", "a positive number or empty.");
  }
  if (has("bigWeekSizePct")) {
    if (inRange(raw.bigWeekSizePct, 10, 100)) value.bigWeekSizePct = raw.bigWeekSizePct;
    else bad("bigWeekSizePct", "10 to 100.");
  }
  if (has("lowWrWindow")) {
    const w = raw.lowWrWindow;
    if (
      isObject(w) &&
      typeof w.enabled === "boolean" &&
      isInt(w.lookbackTrades, 1, 200) &&
      inRange(w.minWrPct, 1, 100) &&
      inRange(w.cutPct, 25, 75)
    )
      value.lowWrWindow = {
        enabled: w.enabled,
        lookbackTrades: w.lookbackTrades,
        minWrPct: w.minWrPct,
        cutPct: w.cutPct,
      };
    else bad("lowWrWindow", "trades 1 to 200, win rate 1 to 100, cut 25 to 75.");
  }
  if (has("contingencies")) {
    const c = raw.contingencies;
    if (
      Array.isArray(c) &&
      c.length <= 20 &&
      c.every((x) => isObject(x) && shortText(x.prompt, 200) && shortText(x.rule, 500))
    )
      value.contingencies = (c as Contingency[]).map(({ prompt, rule }) => ({ prompt, rule }));
    else bad("contingencies", "at most 20 entries, rule up to 500 characters.");
  }
  if (has("weekGainTriggerPct")) {
    if (
      raw.weekGainTriggerPct === null ||
      (inRange(raw.weekGainTriggerPct, 0, 1000) && raw.weekGainTriggerPct > 0)
    )
      value.weekGainTriggerPct = raw.weekGainTriggerPct;
    else bad("weekGainTriggerPct", "a positive number or empty.");
  }
  if (has("minRr")) {
    const m = raw.minRr;
    const r = (x: unknown) => x === null || inRange(x, 0.1, 20);
    if (isObject(m) && r(m.crypto) && r(m.futures) && r(m.gold))
      value.minRr = {
        crypto: m.crypto as number | null,
        futures: m.futures as number | null,
        gold: m.gold as number | null,
      };
    else bad("minRr", "0.1 to 20 or empty.");
  }
  if (has("stopoutBufferMin")) {
    // Clamp instead of reject, so an older stored value outside 5–60 keeps its meaning.
    const m = raw.stopoutBufferMin;
    if (typeof m === "number" && Number.isFinite(m))
      value.stopoutBufferMin = Math.min(60, Math.max(5, Math.round(m)));
    else bad("stopoutBufferMin", "5 to 60 minutes.");
  }
  if (has("eventDay")) {
    const e = raw.eventDay;
    if (isObject(e) && inRange(e.sizeFactor, 0.1, 1) && typeof e.noAnnouncementCandle === "boolean")
      value.eventDay = { sizeFactor: e.sizeFactor, noAnnouncementCandle: e.noAnnouncementCandle };
    else bad("eventDay", "size factor 0.1 to 1.");
  }
  if (has("waitedTargetPct")) {
    if (inRange(raw.waitedTargetPct, 0, 100)) value.waitedTargetPct = raw.waitedTargetPct;
    else bad("waitedTargetPct", "0 to 100.");
  }
  if (has("sampleMin")) {
    if (isInt(raw.sampleMin, 1, 1000)) value.sampleMin = raw.sampleMin;
    else bad("sampleMin", "1 to 1000.");
  }
  if (has("eqBand")) {
    const b = raw.eqBand;
    if (
      Array.isArray(b) &&
      b.length === 2 &&
      inRange(b[0], 0, 1) &&
      inRange(b[1], 0, 1) &&
      b[0] < b[1]
    )
      value.eqBand = [b[0], b[1]];
    else bad("eqBand", "two numbers between 0 and 1, low first.");
  }
  if (has("notesForAi")) {
    if (shortText(raw.notesForAi, 2000)) value.notesForAi = raw.notesForAi;
    else bad("notesForAi", "at most 2000 characters.");
  }
  if (has("lifeFit")) {
    const l = raw.lifeFit;
    if (
      isObject(l) &&
      (l.screenHours === null || inRange(l.screenHours, 0, 24)) &&
      Array.isArray(l.allowedTfs) &&
      l.allowedTfs.every((t) => (TIMEFRAME_CHIPS as readonly unknown[]).includes(t)) &&
      shortText(l.noTradeNote, 160)
    )
      value.lifeFit = {
        screenHours: l.screenHours as number | null,
        allowedTfs: [...new Set(l.allowedTfs as Rulebook["lifeFit"]["allowedTfs"])],
        noTradeNote: l.noTradeNote,
      };
    else bad("lifeFit", "screen hours 0 to 24, known timeframes, note up to 160 characters.");
  }
  return { value, errors };
}

// ---------- formatting ----------

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
/** 1 -> "1", 1.5 -> "1.5", 0.333 -> "0.33". */
export const fmtPct = (n: number) => `${round(n, 2)}%`;

// ---------- WB-01 risk cap ----------

export type RiskLevel = "ok" | "caution" | "over";
export interface RiskCheck {
  level: RiskLevel;
  blocked: boolean;
  overridden: boolean;
  message: string;
  /** The cap in force (the learning cap while learning mode is on). */
  capPct: number;
  /** Where the yellow zone starts today: reduced risk, halved again on event days. */
  softPct: number;
}

export function riskCheck(
  rb: Rulebook,
  input: {
    riskPct: number | null;
    override?: string;
    mixedToday?: boolean;
    eventDay?: boolean;
    /** WB-24: a week that is not normal, or with its own risk. That risk replaces the soft line. */
    week?: { label: string; riskPct: number | null } | null;
  },
): RiskCheck {
  const capPct = rb.learning ? rb.learningRiskPct : rb.maxRiskPct;
  const week = input.week ?? null;
  const softPct = round(
    week?.riskPct ?? rb.reducedRiskPct * (input.eventDay ? rb.eventDay.sizeFactor : 1),
    4,
  );
  const base = { blocked: false, overridden: false, message: "", capPct, softPct };
  if (input.riskPct === null) return { level: "ok", ...base };
  const risk = round(input.riskPct, 4);
  if (risk > capPct) {
    const overridden = (input.override ?? "").trim() !== "";
    return {
      level: "over",
      blocked: rb.mode === "block" && !overridden,
      overridden,
      message: `Risk ${fmtPct(risk)} is above your ${fmtPct(capPct)} cap${rb.learning ? " (learning phase)" : ""}`,
      capPct,
      softPct,
    };
  }
  if ((input.mixedToday || input.eventDay || week) && risk > softPct)
    return {
      level: "caution",
      ...base,
      message: input.eventDay
        ? `Event day: keep the size at ${fmtPct(softPct)} or less and skip the announcement candle`
        : week
          ? `${week.label}: keep the size at ${fmtPct(softPct)} or less`
          : `Mixed day: ${fmtPct(risk)} is above your reduced risk of ${fmtPct(softPct)}`,
    };
  return { level: "ok", ...base };
}

/** Loss in % of the account after n losing trades in a row at risk `riskPct`: 1 - (1 - r)^n. */
export const lossAfter = (riskPct: number, n: number) => (1 - (1 - riskPct / 100) ** n) * 100;

export function lossSeries(rb: Rulebook) {
  const seven = round(lossAfter(rb.maxRiskPct, 7), 1);
  const ten = round(lossAfter(rb.maxRiskPct, 10), 1);
  return {
    seven,
    ten,
    red: rb.maxDrawdownPct !== null && seven > rb.maxDrawdownPct,
  };
}

export const SURVIVAL_HINT =
  "Stefan's rule: 0.5% to 1.0% per trade maximum — mathematical requirement for survival across a large sample.";
/** B-103: the survival hint appears once the cap goes above 1.0%. */
export const lifeFitHint = (rb: Rulebook) => (rb.maxRiskPct > 1 ? SURVIVAL_HINT : null);

// ---------- WB-02 risk increase only with data ----------

export interface RaiseStats {
  /** Whole months between the first trade since `sinceDate` and today. */
  months: number;
  netPnl: number;
  documented: number;
  equity: number | null;
  initialBalance: number | null;
}
export function evaluateRaise(rb: Rulebook, stats: RaiseStats, from: number) {
  const gate = rb.raiseGate;
  const red =
    stats.months < gate.months || stats.netPnl <= 0 || (gate.on && stats.documented < gate.need);
  const notes: string[] = [];
  if (stats.netPnl <= 0) notes.push("Net P&L since the start date is not positive.");
  if (
    stats.equity !== null &&
    stats.initialBalance !== null &&
    stats.initialBalance > 0 &&
    stats.equity < stats.initialBalance
  )
    notes.push("Account is below start balance: no new deposits");
  return {
    red,
    notes,
    message: `${stats.months} of ${gate.months} months of data. ${stats.documented}/${gate.need} documented trades. Stay at ${fmtPct(from)}?`,
  };
}

/** The plan-editor hint next to the risk field; only with the gate switched on. */
export function raiseHint(rb: Rulebook, planRiskPct: number | null): string | null {
  const g = rb.raiseGate;
  if (!g.on || planRiskPct === null || planRiskPct <= g.baseRiskPct) return null;
  return `Above your base risk of ${fmtPct(g.baseRiskPct)}. Raise the risk only with data: ${g.months}+ months and ${g.need} documented trades.`;
}

export function applyCapChange(rb: Rulebook, to: number, reason: string, date: string): Rulebook {
  return {
    ...rb,
    maxRiskPct: to,
    riskCapHistory: [...rb.riskCapHistory, { date, from: rb.maxRiskPct, to, reason }],
  };
}

// ---------- WB-43 psychological threshold (part a: facts, no rule) ----------

/** A step up needs this many trades in a row with the plan followed. */
export const THRESHOLD_STREAK = 30;

/** Trailing run of `true` (plan followed), oldest first. Unjudged trades (null) are skipped. */
export function followedStreak(flags: (boolean | null)[]): number {
  let run = 0;
  for (let i = flags.length - 1; i >= 0; i--) {
    const f = flags[i];
    if (f === null) continue;
    if (!f) break;
    run++;
  }
  return run;
}

/** The next step of the threshold ladder: about x1.5 of the current cap, shown as a percentage. */
export const stepUp = (cap: number) => round(cap * 1.5, 2);

/**
 * Of the last three losses (trades with netPnl < 0, oldest first), how many were followed by a
 * trade with the plan broken. A loss without a following trade does not count as broken.
 */
export function brokeAfterLosses(trades: { netPnl: number; followedPlan: boolean | null }[]) {
  const losses = trades.map((t, i) => ({ i, loss: t.netPnl < 0 })).filter((x) => x.loss);
  const last = losses.slice(-3);
  const broke = last.filter((x) => trades[x.i + 1]?.followedPlan === false).length;
  return { broke, of: last.length };
}

// ---------- WB-03 drawdown line ----------

export interface DrawdownState {
  level: "none" | "ok" | "yellow" | "red";
  ddPct: number;
  ratio: number;
  message: string;
}
export function drawdownState(rb: Rulebook, peak: number, current: number): DrawdownState {
  if (rb.maxDrawdownPct === null || !(peak > 0))
    return { level: "none", ddPct: 0, ratio: 0, message: "" };
  const ddPct = Math.max(0, ((peak - current) / peak) * 100);
  const ratio = ddPct / rb.maxDrawdownPct;
  const level = ratio >= 1 ? "red" : ratio >= 0.7 ? "yellow" : "ok";
  const reaction = rb.drawdownReaction.trim().replace(/[.\s]+$/, "");
  return {
    level,
    ddPct,
    ratio,
    message:
      level === "ok"
        ? ""
        : `${Math.round(ratio * 100)}% of your drawdown line.${reaction ? ` Your reaction: ${reaction}.` : ""}`,
  };
}

// ---------- WB-04 open risk and correlation ----------

/** The group a symbol belongs to, or null. */
export function groupOf(rb: Rulebook, symbol: string): RuleGroup | null {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    rb.groups.find((g) =>
      g.symbols.some((raw) => {
        // Roots are compared as plain text: a stored symbol can never become a pattern.
        const root = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!root) return false;
        if (root.length > 2) return s.startsWith(root);
        // Two-letter futures roots match only with an optional month code and year (NQ, NQZ6, NQZ26).
        return s.startsWith(root) && /^[FGHJKMNQUVXZ]?\d{0,2}$/.test(s.slice(root.length));
      }),
    ) ?? null
  );
}

/** Dollar risk of a trade or plan: distance to the stop x quantity x point value. */
export function tradeRiskUsd(
  t: { avgEntry: number; stopLoss: number | null; quantity: number },
  perPoint: number | null,
): number | null {
  if (t.stopLoss === null || perPoint === null) return null;
  return Math.abs(t.avgEntry - t.stopLoss) * t.quantity * perPoint;
}

export interface OpenPosition {
  symbol: string;
  direction: "long" | "short";
  riskUsd: number | null;
}
export interface OpenRiskSummary {
  /** Open risk of the positions now, without the candidate. */
  totalPct: number | null;
  count: number;
  unknown: number;
  groups: { name: string; direction: "long" | "short"; riskPct: number; count: number }[];
  warnings: string[];
  sameBet: {
    groupName: string;
    direction: "long" | "short";
    groupRiskPct: number | null;
    suggestPct: number;
  } | null;
}

export const splitRiskPct = (rb: Rulebook) => round(rb.maxRiskPct * 0.5, 2);

export function openRiskSummary(
  rb: Rulebook,
  open: OpenPosition[],
  equity: number | null,
  candidate?: OpenPosition,
): OpenRiskSummary {
  const pctOf = (usd: number) => (equity && equity > 0 ? round((usd / equity) * 100, 2) : null);
  const known = open.filter((p) => p.riskUsd !== null);
  const keyOf = (p: OpenPosition) => `${groupOf(rb, p.symbol)?.id ?? "other"}|${p.direction}`;
  const bucket = new Map<
    string,
    { name: string; direction: "long" | "short"; usd: number; count: number }
  >();
  for (const p of known) {
    const k = keyOf(p);
    const b = bucket.get(k) ?? {
      name: groupOf(rb, p.symbol)?.name ?? "Other",
      direction: p.direction,
      usd: 0,
      count: 0,
    };
    b.usd += p.riskUsd!;
    b.count++;
    bucket.set(k, b);
  }
  const totalUsd = known.reduce((s, p) => s + p.riskUsd!, 0);
  const groups = [...bucket.values()].flatMap((b) => {
    const riskPct = pctOf(b.usd);
    return riskPct === null
      ? []
      : [{ name: b.name, direction: b.direction, riskPct, count: b.count }];
  });

  const warnings: string[] = [];
  const verb = candidate ? "would be" : "is";
  const withCandidate = candidate?.riskUsd != null ? totalUsd + candidate.riskUsd : totalUsd;
  const totalAfter = pctOf(withCandidate);
  if (totalAfter !== null && totalAfter > rb.maxOpenRiskPct)
    warnings.push(`Open risk ${verb} ${fmtPct(totalAfter)} (cap ${fmtPct(rb.maxOpenRiskPct)})`);
  if (open.length >= rb.maxPositions)
    warnings.push(`${open.length} positions open (max ${rb.maxPositions})`);
  if (rb.groupRiskPct !== null) {
    const keys = candidate ? [keyOf(candidate)] : [...bucket.keys()];
    for (const k of keys) {
      const b = bucket.get(k);
      const usd =
        (b?.usd ?? 0) + (candidate && keyOf(candidate) === k ? (candidate.riskUsd ?? 0) : 0);
      const pct = pctOf(usd);
      const group = candidate ? groupOf(rb, candidate.symbol) : null;
      const name = b?.name ?? group?.name;
      const direction = b?.direction ?? candidate?.direction;
      if (pct !== null && name && name !== "Other" && direction && pct > rb.groupRiskPct)
        warnings.push(
          `${name} ${direction} group ${verb} ${fmtPct(pct)} (cap ${fmtPct(rb.groupRiskPct)})`,
        );
    }
  }

  let sameBet: OpenRiskSummary["sameBet"] = null;
  const candidateGroup = candidate ? groupOf(rb, candidate.symbol) : null;
  if (candidate && candidateGroup) {
    const same = open.filter(
      (p) => p.direction === candidate.direction && groupOf(rb, p.symbol)?.id === candidateGroup.id,
    );
    if (same.length > 0)
      sameBet = {
        groupName: candidateGroup.name,
        direction: candidate.direction,
        groupRiskPct: pctOf(
          same.reduce((s, p) => s + (p.riskUsd ?? 0), 0) + (candidate.riskUsd ?? 0),
        ),
        suggestPct: splitRiskPct(rb),
      };
  }
  return {
    totalPct: pctOf(totalUsd),
    count: open.length,
    unknown: open.length - known.length,
    groups,
    warnings,
    sameBet,
  };
}

/** B-118: no blind limit long into a possible higher-timeframe displacement. */
export function limitIntoDisplacementWarning(
  orderType: string,
  context: string,
  direction: "long" | "short",
): string | null {
  if (orderType !== "limit" || direction !== "long") return null;
  if (context !== "displacement_down" && context !== "markdown") return null;
  return "Stefan's rule (031 p. 5): Do not place blind limit longs into a potential HTF displacement — wait for LTF reaction/reclaim.";
}

// ---------- WB-05 size-reduction windows ----------

export interface WindowTrade {
  status: string;
  netPnl: number;
  openedAt: string;
  closedAt: string | null;
  riskUsd: number | null;
}
export interface SizeWindow {
  active: boolean;
  left: number;
  total: number;
  kind: "win" | "loss" | null;
  /** Median risk of the 10 trades up to the streak, and the most a window trade may risk. */
  reference: number | null;
  allowed: number | null;
  warnings: string[];
  message: string;
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/**
 * After a streak (win or loss) closed today, the next `windowTrades` trades are half size.
 * `trades` is recent history in any order; `dayStart` is the ISO start of today in the journal
 * timezone. The streak is counted over today's closed trades, like the circuit breaker.
 */
export function sizeWindow(rb: Rulebook, trades: WindowTrade[], dayStart: string): SizeWindow {
  const inactive: SizeWindow = {
    active: false,
    left: 0,
    total: rb.windowTrades,
    kind: null,
    reference: null,
    allowed: null,
    warnings: [],
    message: "",
  };
  const closed = trades
    .filter((t) => t.status !== "open" && t.closedAt)
    .sort((a, b) => a.closedAt!.localeCompare(b.closedAt!));
  let trigger = -1;
  let kind: "win" | "loss" | null = null;
  let count = 0;
  closed.forEach((t, i) => {
    if (t.closedAt! < dayStart) return;
    if (t.status !== "win" && t.status !== "loss") {
      kind = null;
      count = 0;
      return;
    }
    if (t.status === kind) count++;
    else {
      kind = t.status;
      count = 1;
    }
    if (count >= rb.streak) trigger = i;
  });
  if (trigger < 0) return inactive;
  const trig = closed[trigger]!;
  // the window opens with the trade that completed the streak, not with later streak trades
  let start = trigger;
  while (
    start > 0 &&
    closed[start - 1]!.status === trig.status &&
    closed[start - 1]!.closedAt! >= dayStart
  )
    start--;
  const opener = closed[start + rb.streak - 1]!;
  const after = trades
    .filter((t) => t.openedAt > opener.closedAt!)
    .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const left = rb.windowTrades - after.length;
  if (left <= 0) return inactive;

  const pool = closed
    .slice(0, closed.indexOf(opener) + 1)
    .slice(-10)
    .flatMap((t) => (t.riskUsd === null ? [] : [t.riskUsd]));
  const reference = pool.length ? median(pool) : null;
  const factor = (100 - rb.cutPct) / 100;
  const allowed = reference === null ? null : reference * factor * 1.1;
  const sizeLabel = rb.cutPct === 50 ? "half size" : `${100 - rb.cutPct}% size`;
  const warnings: string[] = [];
  after.slice(0, rb.windowTrades).forEach((t, i) => {
    if (allowed !== null && t.riskUsd !== null && t.riskUsd > allowed)
      warnings.push(
        `Risk $${Math.round(t.riskUsd)} > $${Math.round(allowed)} allowed (trade ${i + 1} of ${rb.windowTrades} at ${sizeLabel})`,
      );
  });
  return {
    active: true,
    left,
    total: rb.windowTrades,
    kind: trig.status as "win" | "loss",
    reference,
    allowed,
    warnings,
    message: `${rb.cutPct === 50 ? "Half-size" : `${100 - rb.cutPct}%-size`} window: ${left} ${left === 1 ? "trade" : "trades"} left`,
  };
}

const DAY_MS = 86_400_000;
/** "Big week" notice: once the week's R passes `bigWeekR`, the next 2 days run at reduced size. */
export function bigWeekState(
  rb: Rulebook,
  days: { day: string; r: number }[],
  today: string,
): string | null {
  if (rb.bigWeekR === null) return null;
  let sum = 0;
  let crossed: string | null = null;
  for (const d of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    sum += d.r;
    if (sum >= rb.bigWeekR) {
      crossed = d.day;
      break;
    }
  }
  if (!crossed) return null;
  const since = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${crossed}T00:00:00Z`)) / DAY_MS;
  return since >= 0 && since <= 2 ? `Big week: next 2 days at ${rb.bigWeekSizePct}% size` : null;
}

// ---------- WB-06 if-then rules ----------

/** The rule Felix wrote for a trigger, or null when it is empty. Text only, never a gate. */
/**
 * WB-05: the win rate of the newest decided trades (break-even left out). Only a hint, never a
 * gate; needs a full sample.
 */
export function lowWrState(
  rb: Rulebook,
  closedTrades: { status: string; closedAt: string | null }[],
): {
  active: boolean;
  winRatePct: number | null;
  sample: number;
  targetRiskPct: number;
  message: string;
} {
  const { enabled, lookbackTrades, minWrPct, cutPct } = rb.lowWrWindow;
  const newest = closedTrades
    .filter((t) => t.closedAt && (t.status === "win" || t.status === "loss"))
    .sort((a, b) => b.closedAt!.localeCompare(a.closedAt!))
    .slice(0, lookbackTrades);
  const sample = newest.length;
  const winRatePct = sample
    ? (newest.filter((t) => t.status === "win").length / sample) * 100
    : null;
  const baseRisk = rb.learning ? rb.learningRiskPct : rb.maxRiskPct;
  const active =
    enabled && sample >= lookbackTrades && winRatePct !== null && winRatePct < minWrPct;
  const targetRiskPct = active ? Math.round(baseRisk * (1 - cutPct / 100) * 1000) / 1000 : baseRisk;
  return {
    active,
    winRatePct,
    sample,
    targetRiskPct,
    message: active
      ? `Low-WR environment (${Math.round(winRatePct!)}% over last ${sample} trades): cut risk by ${cutPct}% (target ${fmtPct(targetRiskPct)}) until win rate recovers (036 p. 1).`
      : "",
  };
}

export function contingencyRule(rb: Rulebook, key: ContingencyKey): string | null {
  const rule = rb.contingencies.find((c) => c.prompt === CONTINGENCY_PROMPTS[key])?.rule.trim();
  return rule || null;
}

// ---------- what the pages need from the server ----------

export interface RulebookStatus {
  /** Start balance + realised P&L of the scoped accounts; null without a start balance. */
  equity: number | null;
  initialBalance: number | null;
  /** WB-03: none for prop accounts and without a limit. */
  drawdown: DrawdownState;
  /** WB-02 numbers for the "Change risk cap" dialog. */
  raise: RaiseStats & {
    followedShare: number | null;
    tradesSince: number;
    /** WB-43 a: plans followed in a row, newest run */
    streak: number;
    /** WB-43 a: broken plans after the last three losses */
    afterLosses: { broke: number; of: number };
    /** WB-43 a: plan breaks this week (Monday start) */
    brokenWeek: number;
  };
  /** Open trades and finished plans that still wait for their entry. */
  positions: OpenPosition[];
  readyPlans: (OpenPosition & { id: string })[];
  /** WB-18: the most recently closed trade, for the stop-out buffer. */
  lastClosed?: { key: string; status: string; closedAt: string | null } | null;
  window: SizeWindow;
  bigWeek: string | null;
  lowWr: ReturnType<typeof lowWrState>;
  /** Written if-then rules that apply right now (text only, never a gate). */
  rules: { weekGain: string | null; streakLoss: string | null; correlated: string | null };
  weekGainActive: boolean;
  eventDay: boolean;
}
export interface RulebookPayload {
  rulebook: Rulebook;
  status: RulebookStatus;
}
