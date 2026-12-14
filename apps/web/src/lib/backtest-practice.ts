// Deliberate-practice helpers of the backtester: indicator focus limit, fib level set,
// reality check of the strategy report, trade-list filter/sort and the CSV export.

/** WB-41 / B-114 "No Magic Indicator": more than two layers on the chart blur the price. */
export const INDICATOR_LIMIT = 2;
export const tooManyIndicators = (active: number) => active > INDICATOR_LIMIT;
export const INDICATOR_BADGE = "2+ Indikatoren aktiv – Fokus auf Preisstruktur & Kontext";

// ── fib levels (WB-36) ───────────────────────────────────────────────
export const FIB_SETTING_KEY = "backtest.fib_levels";
export const FIB_DEFAULT = [0, 0.618, 0.658, 0.706, 0.786, 1];
export const FIB_LEVEL_CHOICES = [0, 0.382, 0.5, 0.618, 0.658, 0.706, 0.786, 0.886, 1];

/** Stored level set (JSON list); 0 and 1 stay, unknown values are dropped, broken data = default. */
export function parseFibLevels(raw: unknown): number[] {
  try {
    const list: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(list)) return FIB_DEFAULT;
    const keep = new Set<number>([0, 1]);
    for (const v of list) if (FIB_LEVEL_CHOICES.includes(v as number)) keep.add(v as number);
    return FIB_LEVEL_CHOICES.filter((lv) => keep.has(lv));
  } catch {
    return FIB_DEFAULT;
  }
}

/**
 * A fib runs from the big pivot to the pivot: for a long the first anchor sits at the low and
 * the second at the high (short: the other way round).
 */
export function fibWrongWay(dir: "LONG" | "SHORT", firstPrice: number, secondPrice: number) {
  return dir === "LONG" ? firstPrice > secondPrice : firstPrice < secondPrice;
}
export const FIB_WRONG_WAY_HINT =
  "Fib falsch herum gezeichnet: bei Long beginnt er am Tief (erster Punkt unten), bei Short am Hoch.";

/** Local-storage key of the blind mode (shared by the replay and the workspace header). */
export const BLIND_KEY = "backtest:blind";

/**
 * A trade/order undo is only valid while the replay head still sits where it was offered and
 * no new order or position is open: after that "undo" would rewrite a different situation.
 */
export const undoApplies = (offeredAt: number | null, cursor: number, busy: boolean) =>
  offeredAt !== null && offeredAt === cursor && !busy;

// ── practice scenarios (backtest_sessions.scenario) ─────────────────
export const SCENARIOS = [
  {
    id: "draw-fib",
    label: "Draw the fib",
    text: "Markiere das große Swing-Tief und -Hoch. Prüfe, ob .786 bei einer Aufwärtsbewegung nahe am Tief liegt.",
  },
] as const;
export const scenarioLabel = (id: string) => SCENARIOS.find((s) => s.id === id)?.label ?? id;

// ── post-session check (WB-37 successor: three questions) ────────────
export const REVIEW_QUESTIONS = [
  { key: "hypothesis", label: "Hat sich deine Hypothese bestätigt?" },
  { key: "plan", label: "Welche Entscheidung war nach Plan, welche nicht?" },
  { key: "next", label: "Was änderst du in der nächsten Session?" },
] as const;

export type ReviewAnswers = Record<(typeof REVIEW_QUESTIONS)[number]["key"], string>;

/** Appends the answers to the session notes as one block, so no extra column is needed. */
export function withReviewNotes(notes: string, a: ReviewAnswers, date = new Date()): string {
  const lines = REVIEW_QUESTIONS.filter((q) => a[q.key].trim()).map(
    (q) => `${q.label} ${a[q.key].trim()}`,
  );
  if (!lines.length) return notes;
  const head = `Nachbetrachtung ${date.toLocaleDateString("de-DE")}`;
  return [notes.trim(), [head, ...lines].join("\n")].filter(Boolean).join("\n\n");
}

/** The one-sentence hypothesis typed at the start is the first line of the notes. */
export const hypothesisNotes = (hypothesis: string) =>
  hypothesis.trim() ? `Hypothese: ${hypothesis.trim()}` : "";
export const hypothesisOf = (notes: string) => /^Hypothese: (.*)$/m.exec(notes)?.[1]?.trim() ?? "";

// ── reality check (B-114) ────────────────────────────────────────────
export interface PracticeTrade {
  id: string;
  r: number;
  maeR: number;
  commission: number;
  pnl: number;
  entryAt: number;
  exitAt: number;
  notes: string;
  emotion?: string | null;
  followedPlan?: boolean | null;
  playbookId?: string | null;
  direction: string;
}

export const SMALL_SAMPLE = 30;

export function realityCheck(trades: PracticeTrade[]): string[] {
  const lines: string[] = [];
  if (trades.length < SMALL_SAMPLE)
    lines.push(`Kleine Stichprobe: ${trades.length} Trades (unter 30 – Beobachtung, kein Beleg).`);
  if (trades.length && trades.every((t) => !t.commission))
    lines.push("Brutto-Ergebnis: Gebühren, Slippage und Steuern sind nicht abgezogen.");
  const winners = trades.filter((t) => t.r > 0);
  if (winners.length) {
    const worst = Math.max(...winners.map((t) => Math.abs(t.maeR)));
    lines.push(`Gewinner liefen bis zu -${worst.toFixed(1)}R ins Minus, bevor das Ziel kam.`);
  }
  lines.push(
    "Prüfe bei Fib-/Level-Setups: Wurden Anker und Level vor der Reaktion gezeichnet (kein Hindsight)?",
  );
  return lines;
}

// ── trade list: filter + sort ────────────────────────────────────────
export interface TradeListOptions {
  sort?: "date" | "r" | "pnl";
  dir?: "asc" | "desc";
  result?: "all" | "win" | "loss";
  emotion?: string;
  plan?: "all" | "yes" | "no";
  playbookId?: string;
}

export function filterSortTrades<T extends PracticeTrade>(trades: T[], o: TradeListOptions): T[] {
  const sort = o.sort ?? "date";
  const sign = (o.dir ?? "desc") === "desc" ? -1 : 1;
  const key = (t: T) => (sort === "r" ? t.r : sort === "pnl" ? t.pnl : t.exitAt);
  return trades
    .filter((t) => (o.result === "win" ? t.r > 0 : o.result === "loss" ? t.r <= 0 : true))
    .filter((t) => !o.emotion || t.emotion === o.emotion)
    .filter((t) => (o.plan === "yes" ? t.followedPlan === true : true))
    .filter((t) => (o.plan === "no" ? t.followedPlan === false : true))
    .filter((t) => !o.playbookId || t.playbookId === o.playbookId)
    .sort((a, b) => sign * (key(a) - key(b)));
}

// ── CSV export ───────────────────────────────────────────────────────
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One line per trade; time stamps as ISO strings. */
export function sessionCsv(trades: Partial<PracticeTrade>[]): string {
  const cols = [
    "entryAt",
    "exitAt",
    "direction",
    "r",
    "pnl",
    "commission",
    "maeR",
    "notes",
  ] as const;
  const time = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v).toISOString() : "");
  const rows = trades.map((t) =>
    cols.map((c) => cell(c === "entryAt" || c === "exitAt" ? time(t[c]) : t[c])).join(","),
  );
  return [cols.join(","), ...rows].join("\n");
}
