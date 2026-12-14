/**
 * WB-26/27 and WB-43 b: the weekly reflection. The journal shows facts next to a claim; nothing
 * here is sent to the AI and nothing is a gate.
 */

export type ReflectionChoice = "yes" | "no" | "unsure";
export const REFLECTION_CHOICES: readonly ReflectionChoice[] = ["yes", "no", "unsure"];

/**
 * `positive`: the statement is the good one ("I am patient"), so Yes claims a clean week.
 * A negative one ("I skipped my reviews") claims a clean week with No.
 */
export const REFLECTION_POOL = [
  { key: "icarus_wait", text: "I stopped waiting for my full setup.", positive: false },
  { key: "icarus_review", text: "I skipped my reviews.", positive: false },
  { key: "icarus_seen", text: "I traded to be seen being right.", positive: false },
  { key: "icarus_size", text: "I changed my size without a reason.", positive: false },
  { key: "icarus_irritated", text: "I was irritated by losing.", positive: false },
  {
    key: "att_confirm",
    text: "I skipped a valid setup for one more confirmation.",
    positive: false,
  },
  {
    key: "att_fail",
    text: "I spent more effort on why a clean setup might fail than on why it works.",
    positive: false,
  },
  {
    key: "att_excuses",
    text: "My loss notes list outside causes, not what I will do differently.",
    positive: false,
  },
  { key: "att_opinions", text: "Other people's opinions colored my reads.", positive: false },
  { key: "plant_disc", text: "I am disciplined.", positive: true },
  { key: "plant_plan", text: "I follow my plan.", positive: true },
  { key: "plant_patient", text: "I am patient.", positive: true },
] as const;

export type ReflectionKey = (typeof REFLECTION_POOL)[number]["key"];
export const isReflectionKey = (key: unknown): key is ReflectionKey =>
  REFLECTION_POOL.some((q) => q.key === key);

/** Keys that are stored next to the pool questions in the same table. */
export const EXTRA_KEYS = [
  "action",
  "leak_name",
  "best_trade",
  "best_setup",
  "best_feel",
  "best_manage",
] as const;
export const BEST_TAG = "best-execution";

/** The six leaks of WB-43 b, with the counter-measure the source names. */
export interface Leak {
  key: string;
  name: string;
  quote: string;
  fix: string;
  link?: string;
}
export const LEAKS: readonly Leak[] = [
  {
    key: "hedger",
    name: "The Hedger",
    quote: "Hedging a loser instead of accepting the loss.",
    fix: "Cut size until a full stop feels like running costs, then let the stop hit.",
  },
  {
    key: "giver_back",
    name: "The Giver-Back",
    quote: "Up first, then gave a lot back.",
    fix: "Step back one level, then climb slowly again (money thermostat).",
  },
  {
    key: "frozen_deer",
    name: "The Frozen Deer",
    quote: "Found good levels, then froze when price got there.",
    fix: "Halve the size; if you can pull the trigger at half size, you found the real threshold.",
  },
  {
    key: "avenger",
    name: "The Avenger",
    quote: "Tilting after a bad trade and trying to win it back at once.",
    fix: "Next trade after a stinging loss: half size, or none until tomorrow.",
    link: "/rules#WB-05",
  },
  {
    key: "pocket_gambler",
    name: "The Pocket Gambler",
    quote: "Trading from the phone and risking too much.",
    fix: "On the phone only manage trades; never choose the size there.",
  },
  {
    key: "hunted",
    name: "The Hunted",
    quote: "Always stopped out, it feels like being hunted.",
    fix: "Smaller size, so the stop sits beyond the liquidity, not on it.",
  },
];
export const isLeakKey = (key: unknown): boolean => LEAKS.some((l) => l.key === key);

/** "2026-W48" for a day key. */
export function isoWeekKey(dayKey: string): string {
  const d = new Date(`${dayKey}T12:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow); // the Thursday decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1, 12)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Monday and Sunday of "2026-W48"; null for anything else. */
export function weekBounds(key: string): { from: string; to: string } | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) return null;
  const week = Number(m[2]);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4, 12));
  const mondayOfWeek1 = jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * 86_400_000;
  const monday = new Date(mondayOfWeek1 + (week - 1) * 7 * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return { from: day(monday), to: day(sunday) };
}

/** 3 questions per week: index = (ISO week x 3 + k) mod 12. A plus week leads with an icarus one. */
export function pickQuestions(
  weekKey: string,
  opts: { plusWeek?: boolean; answeredIcarus?: readonly string[] } = {},
): ReflectionKey[] {
  const week = Number(weekKey.slice(-2));
  const keys = [0, 1, 2].map((k) => REFLECTION_POOL[(week * 3 + k) % 12]!.key as ReflectionKey);
  if (!opts.plusWeek) return keys;
  const next = REFLECTION_POOL.find(
    (q) => q.key.startsWith("icarus_") && !opts.answeredIcarus?.includes(q.key),
  )?.key;
  if (!next) return keys;
  return [next, ...keys.filter((k) => k !== next)].slice(0, 3);
}

/** Two or more Yes on the icarus questions: a hint, not a gate. */
export const tightenRules = (answers: Record<string, string | null | undefined>): boolean =>
  Object.entries(answers).filter(([k, v]) => k.startsWith("icarus_") && v === "yes").length >= 2;

/** The claim says "clean" but the fact is more than 20 % off: a mark, nothing more. */
export function factFlag(key: string, choice: string | null, badShare: number | null): boolean {
  const q = REFLECTION_POOL.find((p) => p.key === key);
  if (!q || badShare === null) return false;
  const claimsClean = q.positive ? choice === "yes" : choice === "no";
  return claimsClean && badShare > 0.2;
}

/** The most repeated mistake tag; ties go to the first one seen. */
export function topLeak(tagLists: string[][]): { tag: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const tags of tagLists) for (const t of tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  let best: { tag: string; count: number } | null = null;
  for (const [tag, count] of counts) if (!best || count > best.count) best = { tag, count };
  return best;
}

export interface FactInput {
  trades: number;
  tradingDays: number;
  /** trading days with an after-session answer in the routine */
  reviewedDays: number;
  /** trading days with a journal note or a routine */
  journalDays: number;
  forced: number;
  typed: number;
  riskAvg: number | null;
  riskMedianBefore: number | null;
  missedPlans: number;
  lossTrades: number;
  lossWithoutNote: number;
  tagCounts: Record<string, number>;
}
export interface Fact {
  text: string;
  /** share of the "bad" side, 0..1; null when the fact is a count or unknown */
  badShare: number | null;
}

const NONE: Fact = { text: "", badShare: null };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the journal can count for each question; a question without data gets an empty fact. */
export function buildFacts(i: FactInput): Record<ReflectionKey, Fact> {
  const share = (n: number, of: number, what: string, none: string): Fact =>
    of > 0 ? { text: `${n} of ${of} ${what}`, badShare: n / of } : { text: none, badShare: null };
  const tag = (name: string) => i.tagCounts[name] ?? 0;
  const risk =
    i.riskAvg !== null && i.riskMedianBefore
      ? {
          text: `Avg risk ${Math.round(i.riskAvg)} vs median ${Math.round(i.riskMedianBefore)} of the 4 weeks before`,
          badShare: Math.abs(i.riskAvg / i.riskMedianBefore - 1),
        }
      : { text: "no risk history to compare", badShare: null };
  return {
    icarus_wait: share(i.forced, i.typed, "entries forced", "no entry typed this week"),
    icarus_review: share(
      Math.max(0, i.tradingDays - i.reviewedDays),
      i.tradingDays,
      "trading days without an after-session",
      "no trading day this week",
    ),
    icarus_seen: NONE,
    icarus_size: risk,
    icarus_irritated: NONE,
    att_confirm: { text: plural(i.missedPlans, "missed plan", "missed plans"), badShare: null },
    att_fail: NONE,
    att_excuses: share(
      i.lossWithoutNote,
      i.lossTrades,
      "loss trades without a note",
      "no loss trade this week",
    ),
    att_opinions: {
      text: `${plural(tag("Needed approval"), "trade", "trades")} marked Needed approval`,
      badShare: i.trades > 0 ? tag("Needed approval") / i.trades : null,
    },
    plant_disc: share(
      Math.max(0, i.tradingDays - i.journalDays),
      i.tradingDays,
      "trading days without a journal entry",
      "no trading day this week",
    ),
    plant_plan: share(tag("Moved stop"), i.trades, "trades with stop moved", "no trades this week"),
    plant_patient: share(
      tag("Entered early"),
      i.trades,
      "trades entered early",
      "no trades this week",
    ),
  };
}
