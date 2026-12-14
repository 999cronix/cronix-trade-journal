/**
 * What kind of week it is for a NY-session trader: the USD high-impact releases of the week
 * (from the free ForexFactory weekly calendar) and the week types they make, e.g. an NFP week
 * or a CPI + OPEX week. The journal stores each week as it sees it; there is no history.
 */

export interface CalendarEvent {
  title: string;
  country: string;
  /** ISO time with offset, e.g. 2026-10-02T08:30:00-04:00 */
  date: string;
  impact: string;
  forecast?: string;
  previous?: string;
}

export interface NewsEvent {
  title: string;
  at: string;
  /** From the calendar feed; it has no actual value, the trader adds that. */
  forecast?: string;
  previous?: string;
}

export interface NewsWeek {
  /** Monday of the week, yyyy-mm-dd */
  weekStart: string;
  types: string[];
  events: NewsEvent[];
}

const TYPES: [string, RegExp][] = [
  ["NFP", /non-farm|nonfarm/i],
  ["CPI", /\bCPI\b/],
  ["PPI", /\bPPI\b/],
  ["FOMC", /FOMC|Federal Funds Rate|Fed Chair/i],
  ["PCE", /\bPCE\b/],
  ["GDP", /\bGDP\b/],
];

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Monday (UTC calendar) of the week that contains the given day. */
export function weekStartOf(isoOrDay: string): string {
  const d = Date.parse(isoOrDay.slice(0, 10));
  const weekday = (new Date(d).getUTCDay() + 6) % 7; // Mon = 0
  return ymd(d - weekday * DAY);
}

/** Monthly options expiry is the third Friday; in Mar, Jun, Sep and Dec it's quad witching. */
export function opexTypes(weekStart: string): string[] {
  const monday = Date.parse(weekStart);
  const friday = new Date(monday + 4 * DAY);
  const dayOfMonth = friday.getUTCDate();
  if (dayOfMonth < 15 || dayOfMonth > 21) return [];
  return friday.getUTCMonth() % 3 === 2 ? ["OPEX", "Quad witching"] : ["OPEX"];
}

/** The week's USD high-impact events and its types ("Quiet" when there are none). */
export function newsWeek(events: CalendarEvent[], weekStart: string): NewsWeek {
  const usd = events.filter(
    (e) => e.country === "USD" && (e.impact === "High" || e.impact === "Holiday"),
  );
  const high = usd.filter((e) => e.impact === "High");
  const types = TYPES.filter(([, re]) => high.some((e) => re.test(e.title))).map(([t]) => t);
  if (usd.some((e) => e.impact === "Holiday")) types.push("Holiday");
  types.push(...opexTypes(weekStart));
  if (!high.length) types.push("Quiet");
  return {
    weekStart,
    types,
    events: usd
      .map((e) => ({
        title: e.title,
        at: new Date(e.date).toISOString(),
        forecast: e.forecast ?? "",
        previous: e.previous ?? "",
      }))
      .sort((a, b) => a.at.localeCompare(b.at)),
  };
}

/**
 * Every stored event whose title matches the query, newest first. A week type ("NFP", "CPI")
 * matches all its releases ("Non-Farm Employment Change", "Core CPI m/m"…); anything else is a
 * case-insensitive substring of the title.
 */
export function searchNewsEvents(weeks: NewsWeek[], query: string): NewsEvent[] {
  const q = query.trim();
  if (!q) return [];
  const type = TYPES.find(([name]) => name.toLowerCase() === q.toLowerCase());
  const match = (title: string) =>
    type ? type[1].test(title) : title.toLowerCase().includes(q.toLowerCase());
  return weeks
    .flatMap((w) => w.events)
    .filter((e) => match(e.title) && !/holiday/i.test(e.title))
    .sort((a, b) => b.at.localeCompare(a.at));
}
