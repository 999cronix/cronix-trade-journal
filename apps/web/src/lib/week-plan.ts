/**
 * The type of the week (WB-24, B-097, B-117): normal, an NFP, FOMC or CPI week, the month-end
 * week, a holiday week or a summer low-liquidity chop. It steers risk and trade count, and it is
 * stored per week in `week_plans` (the news calendar in `news_weeks` stays a pure fetch store).
 * Pure: no DB, no fetch.
 */

export const WEEK_TYPES = [
  { id: "normal", label: "Normal" },
  { id: "nfp", label: "NFP" },
  { id: "fomc", label: "FOMC" },
  { id: "cpi", label: "CPI" },
  { id: "month_end", label: "Month-end (wait for close)" },
  { id: "holiday", label: "Holiday" },
  { id: "summer_chop", label: "Summer / Low-Liq Chop" },
] as const;
export type WeekTypeId = (typeof WEEK_TYPES)[number]["id"];

const IDS: readonly string[] = WEEK_TYPES.map((t) => t.id);
const SHORT_LABEL: Record<string, string> = {
  nfp: "NFP",
  fomc: "FOMC",
  cpi: "CPI",
  month_end: "Month-end",
  holiday: "Holiday",
  summer_chop: "Summer chop",
};

/** The stored comma list as ids in list order; empty or unknown values give `["normal"]`. */
export function parseWeekTypes(stored: string): WeekTypeId[] {
  const set = new Set(stored.split(",").map((s) => s.trim()));
  const picked = WEEK_TYPES.filter((t) => t.id !== "normal" && set.has(t.id)).map((t) => t.id);
  return picked.length ? picked : ["normal"];
}

/** Normal excludes the rest; an empty choice is normal. */
export function joinWeekTypes(ids: readonly string[]): string {
  const picked = ids.filter((id) => IDS.includes(id) && id !== "normal");
  return picked.length ? picked.join(",") : "normal";
}

export const isReducedWeek = (types: readonly string[]) => types.some((t) => t !== "normal");

const DAY_MS = 86_400_000;

/** Is a day of the Monday-to-Friday week the last weekday of its month? (Holidays ignored.) */
function hasMonthEnd(weekStart: string): boolean {
  const monday = Date.parse(`${weekStart}T00:00:00Z`);
  for (let i = 0; i < 5; i++) {
    const day = new Date(monday + i * DAY_MS);
    const next = new Date(monday + (i === 4 ? 7 : i + 1) * DAY_MS);
    if (day.getUTCMonth() !== next.getUTCMonth()) return true;
    // the raid of the previous month often comes on the 2nd to 4th (036 p. 7)
    const dom = day.getUTCDate();
    if (dom >= 2 && dom <= 4) return true;
  }
  return false;
}

/**
 * What the calendar suggests for the week of `weekStart` (a Monday): the types from the stored
 * news week (`newsTypes`, e.g. ["NFP", "OPEX"]) plus Month-end for the week of the month's last
 * trading day. Empty when nothing stands out; the trader still chooses.
 */
export function suggestWeekTypes(weekStart: string, newsTypes: readonly string[]): WeekTypeId[] {
  const found = new Set<string>();
  if (newsTypes.includes("NFP")) found.add("nfp");
  if (newsTypes.includes("FOMC")) found.add("fomc");
  if (newsTypes.includes("CPI")) found.add("cpi");
  if (newsTypes.includes("Holiday")) found.add("holiday");
  if (hasMonthEnd(weekStart)) found.add("month_end");
  return WEEK_TYPES.filter((t) => found.has(t.id)).map((t) => t.id);
}

export interface WeekHint {
  id: WeekTypeId;
  text: string;
}

const HINTS: Partial<Record<WeekTypeId, string[]>> = {
  nfp: [
    "NFP week: a low-probability environment. Majors only, little capital; high-probability setups come after the month close.",
    "NFP week (Stefan's rule): Fade impulsive pumps/dumps into HTF pivots after sweep + reclaim. Main reversal window: Tuesday or Thursday. Lower risk and use wider stops until confirmation.",
  ],
  fomc: [
    "Weekly candle closing on FOMC is unreliable: breakouts count next week after confirmation",
  ],
  month_end: [
    "No bottom or top is confirmed until a proper Weekly and Monthly close; watch for the post-close pWH / pMH raid on the 2nd, 3rd or 4th of the new month (036 p. 7).",
  ],
  summer_chop: [
    "Summer / low-liquidity PA (Stefan's rule, 031 p. 4): Expect counterintuitive volatility designed to manipulate in time and emotion. Demand extremes, cut frequency, and take partials early.",
  ],
};

/** The notes under the week type: only for the chosen types, none in a normal week. */
export const weekHints = (types: readonly string[]): WeekHint[] =>
  WEEK_TYPES.flatMap((t) =>
    types.includes(t.id) ? (HINTS[t.id] ?? []).map((text) => ({ id: t.id, text })) : [],
  );

/** Short chip text for the plan editor, e.g. "NFP week". Empty for a normal week. */
export const weekChipLabel = (types: readonly string[]) => {
  const named = types.filter((t) => t !== "normal").map((t) => SHORT_LABEL[t] ?? t);
  return named.length ? `${named.join(" + ")} week` : "";
};

/**
 * What `riskCheck` needs from the week: null for a normal week without its own risk, else the
 * label and the risk of the week (null = use the reduced risk).
 */
export function weekRiskInput(
  types: readonly string[],
  riskPct: number | null,
): { label: string; riskPct: number | null } | null {
  if (!isReducedWeek(types) && riskPct === null) return null;
  return { label: weekChipLabel(types) || "Week risk", riskPct };
}
