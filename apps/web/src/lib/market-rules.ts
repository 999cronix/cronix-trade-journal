/**
 * Market rules (WB-33 to WB-35, WB-42, KI-13): "when USDT.D is at must-hold support, crypto longs
 * face a headwind". The rules are data in `knowledge/market-rules.json`, each with a source and
 * a status Felix sets in the app (draft, approved, rejected). Felix sets the market states in
 * the outlook; the app only matches them. Pure: no file access and no DB, so the server, the
 * pages and the tests share it. A hint is never a gate and never an entry signal.
 */
import { assetFor, type Horizon, type OutlookAsset } from "./outlook-assets";

export type RuleStatus = "draft" | "approved" | "rejected";
export type RuleGroup = "crypto" | "alts" | "BTC" | "ETH";
export type RuleDirection = "long" | "short" | "both";
export type RuleEffect = "tailwind" | "headwind" | "neutral";

export interface RuleThen {
  group: RuleGroup;
  direction: RuleDirection;
  effect: RuleEffect;
}
export interface MarketRule {
  id: string;
  if: {
    asset: string;
    state: string;
    /** Only for plans of this horizon (swing = weekly). */ horizon?: Horizon;
  };
  then: RuleThen[];
  text: string;
  source: { kind: "pdf" | "vault"; ref: string };
  confidence: "clear";
  note: string;
}

export interface StateOption {
  id: string;
  label: string;
}

/** The fixed state lists. Keys are outlook assets, `PAIR:…` pairs, or the Wyckoff phase. */
export const STATE_LISTS: Record<string, StateOption[]> = {
  "USDT.D": [
    { id: "rising", label: "Rising, key levels hold" },
    { id: "at_support", label: "At must-hold support" },
    { id: "rejected_at_high", label: "Rejected at range high / resistance" },
    { id: "double_bottom_at_range_low", label: "Double bottom at range low" },
    { id: "mid_range", label: "Mid range" },
    { id: "unclear", label: "Unclear" },
  ],
  TOTAL: [
    { id: "rejecting_range_high", label: "Rejecting range high" },
    { id: "struggling_at_key_level", label: "Struggling at key level" },
    { id: "trendline_broken_into_resistance", label: "Trendline broken into resistance" },
    { id: "breaking_out_holding", label: "Breaking out and holding" },
    { id: "mid_range", label: "Mid range" },
    { id: "unclear", label: "Unclear" },
  ],
  OTHERS: [
    { id: "above_key_level", label: "Above key level" },
    { id: "at_equilibrium", label: "At equilibrium, no-touch" },
    { id: "below_key_level", label: "Below key level" },
    { id: "wrong_side_of_trendline", label: "Wrong side of trendline" },
    { id: "unclear", label: "Unclear" },
  ],
  DXY: [
    { id: "rejecting_key_level", label: "Rejecting key level" },
    { id: "reclaiming_with_strength", label: "Reclaiming with strength" },
    { id: "mid_range", label: "Mid range" },
    { id: "unclear", label: "Unclear" },
  ],
  BTC: [
    { id: "local_structure_present", label: "Local structure present" },
    { id: "no_local_structure_yet", label: "No local structure yet" },
    { id: "retracing_to_lower_level", label: "Retracing to a lower level" },
    { id: "unclear", label: "Unclear" },
  ],
  "PAIR:ETHBTC": [
    { id: "broke_up_retest_holds", label: "Broke up, retest holds" },
    { id: "beyond_line_unconfirmed", label: "Beyond the line, unconfirmed" },
    { id: "inside_range", label: "Inside range" },
    { id: "unclear", label: "Unclear" },
  ],
  "PAIR:SMT-BTC-ETH": [
    { id: "btc_swept_eth_not", label: "BTC swept, ETH did not" },
    { id: "eth_swept_btc_not", label: "ETH swept, BTC did not" },
    { id: "none", label: "None" },
  ],
  "PAIR:SMT-TOTAL-BTC": [
    { id: "total_swept_btc_not", label: "TOTAL swept, BTC did not" },
    { id: "none", label: "None" },
  ],
  "PAIR:USDC.D": [
    { id: "trendline_bounce_3drives", label: "Trendline support bounce into 3-drives high" },
    { id: "none", label: "None" },
  ],
  WYCKOFF: [
    { id: "accumulation", label: "Accumulation" },
    { id: "markup", label: "Markup (demand > supply)" },
    { id: "distribution", label: "Distribution" },
    { id: "markdown", label: "Markdown (supply > demand, needs time for accumulation)" },
  ],
};

/** The pairs and the stablecoin lens: they have no card in the grid, only the "Pairs" panel. */
export const PAIRS: { key: string; label: string }[] = [
  { key: "PAIR:ETHBTC", label: "ETH/BTC" },
  { key: "PAIR:SMT-BTC-ETH", label: "SMT: BTC vs ETH" },
  { key: "PAIR:SMT-TOTAL-BTC", label: "SMT: TOTAL vs BTC" },
  { key: "PAIR:USDC.D", label: "USDC.D" },
];
export const isPairKey = (key: string) => PAIRS.some((p) => p.key === key);

/** Assets whose outlook card carries the State chips and the Key level. */
export const STATE_ASSETS = ["USDT.D", "TOTAL", "OTHERS", "DXY", "BTC"] as const;
/** Weekly index cards that are no trading symbol: no Wyckoff phase on them. */
export const NO_WYCKOFF = ["USDT.D", "TOTAL", "OTHERS", "DXY"];

export const stateLabel = (asset: string, state: string) =>
  STATE_LISTS[asset]?.find((s) => s.id === state)?.label ?? state;

export const assetLabel = (key: string) =>
  PAIRS.find((p) => p.key === key)?.label ?? (key === "WYCKOFF" ? "Wyckoff phase" : key);

// ---------- validation of the rule file ----------

const GROUPS: readonly string[] = ["crypto", "alts", "BTC", "ETH"];
const DIRECTIONS: readonly string[] = ["long", "short", "both"];
const EFFECTS: readonly string[] = ["tailwind", "headwind", "neutral"];
/** A number of three or more digits would be a fixed price level. */
const PRICE_LEVEL = /\d{3,}|\d[.,]\d{3}/;

export type RulesResult = { ok: true; rules: MarketRule[] } | { ok: false; errors: string[] };

const str = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Checks the file's shape, the fixed lists and the "no fixed price level" rule. */
export function validateMarketRules(raw: unknown): RulesResult {
  const errors: string[] = [];
  const list = (raw as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(list)) return { ok: false, errors: ["rules must be a list."] };
  const seen = new Set<string>();
  const rules: MarketRule[] = [];
  for (const item of list as Record<string, any>[]) {
    const id = String(item?.id ?? "?");
    const fail = (why: string) => errors.push(`${id}: ${why}`);
    if (!/^MR-\d{2}$/.test(id)) fail("id must look like MR-01.");
    if (seen.has(id)) fail("duplicate id.");
    seen.add(id);
    const states = STATE_LISTS[String(item?.if?.asset)];
    if (!states) fail("unknown asset in if.");
    else if (!states.some((s) => s.id === item.if.state)) fail("state is not in the fixed list.");
    if (
      item?.if?.horizon !== undefined &&
      item.if.horizon !== "weekly" &&
      item.if.horizon !== "daily"
    )
      fail("invalid horizon.");
    if (
      !Array.isArray(item?.then) ||
      !item.then.length ||
      !item.then.every(
        (t: Record<string, unknown>) =>
          GROUPS.includes(String(t.group)) &&
          DIRECTIONS.includes(String(t.direction)) &&
          EFFECTS.includes(String(t.effect)),
      )
    )
      fail("then needs group, direction and effect from the fixed lists.");
    if (!str(item?.text, 400)) fail("text is missing.");
    else if (PRICE_LEVEL.test(item.text)) fail("text contains a number with three or more digits.");
    if (typeof item?.note !== "string" || item.note.length > 400) fail("note is missing.");
    else if (PRICE_LEVEL.test(item.note)) fail("note contains a number with three or more digits.");
    if (!["pdf", "vault"].includes(item?.source?.kind) || !str(item?.source?.ref, 200))
      fail("source needs a kind and a ref.");
    if (item?.confidence !== "clear") fail("only clear rules are allowed.");
    if (!errors.some((e) => e.startsWith(`${id}:`))) rules.push(item as MarketRule);
  }
  return errors.length ? { ok: false, errors } : { ok: true, rules };
}

// ---------- which rules apply to which plan ----------

const CRYPTO_ASSETS = new Set([
  "BTC",
  "ETH",
  "SOL",
  "HYPE",
  "TAO",
  "SUI",
  "ZEC",
  "ONDO",
  "DOGE",
  "XRP",
  "NEAR",
]);
const CRYPTO_QUOTE = /(USDT|USDC|PERP)$/;

/**
 * The groups a plan symbol belongs to: `crypto` (all crypto), `alts` (crypto without BTC and
 * ETH), `BTC`, `ETH`. Index and gold plans belong to none, so they never get a crypto hint.
 */
export function symbolGroups(symbol: string, extra: OutlookAsset[] = []): Set<RuleGroup> {
  const key = assetFor(symbol, extra);
  const cleaned = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const crypto = CRYPTO_ASSETS.has(key) || (key === "OTHER" && CRYPTO_QUOTE.test(cleaned));
  if (!crypto) return new Set();
  if (key === "BTC") return new Set(["crypto", "BTC"]);
  if (key === "ETH") return new Set(["crypto", "ETH"]);
  return new Set(["crypto", "alts"]);
}

export interface PlanTarget {
  symbol: string;
  direction: "long" | "short";
  horizon: Horizon;
  extra?: OutlookAsset[];
}
export interface RuleContext {
  /** State per outlook asset, `PAIR:…` key, or `WYCKOFF` (the plan asset's phase). */
  states: Record<string, string>;
  /** Status per rule id; no entry counts as draft. */
  status: Record<string, RuleStatus | undefined>;
}
export interface RuleHint {
  ruleId: string;
  effect: RuleEffect;
  group: RuleGroup;
  direction: RuleDirection;
  asset: string;
  state: string;
  text: string;
  source: string;
  seen?: number;
  worked?: number;
}

const matches = (rule: MarketRule, ctx: RuleContext) =>
  ctx.status[rule.id] === "approved" && ctx.states[rule.if.asset] === rule.if.state;

/** Approved rules whose state is set: the "Market rules" strip in the outlook. */
export const activeRules = (
  rules: MarketRule[],
  states: Record<string, string>,
  status: RuleContext["status"],
): MarketRule[] => rules.filter((r) => matches(r, { states, status }));

/** BTC and ETH rows name one asset, alts a family, crypto everything: the narrower one wins. */
const SPECIFICITY: Record<RuleGroup, number> = { BTC: 3, ETH: 3, alts: 2, crypto: 1 };

/**
 * The hints for one plan: approved rules whose state is set and that name the plan's group and
 * direction. Never a gate. Gold and index plans match no group.
 */
export function evaluateMarketRules(
  rules: MarketRule[],
  ctx: RuleContext,
  plan: PlanTarget,
): RuleHint[] {
  const groups = symbolGroups(plan.symbol, plan.extra);
  const hints: RuleHint[] = [];
  for (const rule of rules) {
    if (!matches(rule, ctx)) continue;
    if (rule.if.horizon && rule.if.horizon !== plan.horizon) continue;
    const entry = rule.then
      .filter(
        (t) => groups.has(t.group) && (t.direction === "both" || t.direction === plan.direction),
      )
      .sort((a, b) => SPECIFICITY[b.group] - SPECIFICITY[a.group])[0];
    if (!entry) continue;
    hints.push({
      ruleId: rule.id,
      effect: entry.effect,
      group: entry.group,
      direction: entry.direction,
      asset: rule.if.asset,
      state: rule.if.state,
      text: rule.text,
      source: rule.source.ref,
    });
  }
  return hints;
}

// ---------- words on screen ----------

/** "tracking, 3 seen" below 20 observations, from 20 "tested: worked 12 of 20". */
export const observationLabel = (seen: number, worked: number) =>
  seen >= 20 ? `tested: worked ${worked} of ${seen}` : `tracking, ${seen} seen`;

export const EFFECT_WORD: Record<RuleEffect, string> = {
  tailwind: "Tailwind",
  headwind: "Headwind",
  neutral: "Neutral",
};

/**
 * "Headwind: USDT.D At must-hold support (Rule MR-01, Stefan's statement, 019 S. 4, tracking, 3
 * seen)." Empty when the rule id or the source is missing: such a hint is not rendered.
 */
export function hintLine(hint: RuleHint): string {
  if (!hint.ruleId || !hint.source) return "";
  const record = observationLabel(hint.seen ?? 0, hint.worked ?? 0);
  return `${EFFECT_WORD[hint.effect]}: ${assetLabel(hint.asset)} ${stateLabel(hint.asset, hint.state)} (Rule ${hint.ruleId}, Stefan's statement, ${hint.source}, ${record}).`;
}

/** The outlook strip line: id, text, state, what it means for whom, source, track record. */
export function stripLine(rule: MarketRule, seen = 0, worked = 0): string {
  const then = rule.then.map((t) => `${t.group} ${t.direction}: ${t.effect}`).join("; ");
  return `${rule.id} · ${rule.text} · ${assetLabel(rule.if.asset)} ${stateLabel(rule.if.asset, rule.if.state)} → ${then} · ${rule.source.ref} · ${observationLabel(seen, worked)}`;
}

/** KI-13: the only market relations the AI may use, the approved rules. Empty without any. */
export function marketRulesBlock(rules: MarketRule[], status: RuleContext["status"]): string {
  const lines = rules
    .filter((r) => status[r.id] === "approved")
    .map(
      (r) =>
        `[${r.id}] ${assetLabel(r.if.asset)} ${stateLabel(r.if.asset, r.if.state)}: ${r.then.map((t) => `${t.group} ${t.direction} ${t.effect}`).join(", ")}. ${r.text} (source ${r.source.ref}; Stefan's statement, date-bound)`,
    );
  return lines.length ? `<market_rules>\n${lines.join("\n")}\n</market_rules>` : "";
}
