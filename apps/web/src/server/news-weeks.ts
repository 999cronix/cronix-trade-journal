import { db, newsWeeks } from "@/db";
import { newsWeek, weekStartOf, type CalendarEvent, type NewsWeek } from "@/lib/news-weeks";
import { nyOffset } from "@/lib/trainer-sessions";
import { externalMarketFetchDisabled } from "./settings";

const FEED = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const FRESH_MS = 6 * 3_600_000;

const toWeek = (row: typeof newsWeeks.$inferSelect): NewsWeek => ({
  weekStart: row.weekStart,
  types: JSON.parse(row.typesJson),
  events: JSON.parse(row.eventsJson),
});

/** Every week the journal has seen, by Monday. */
export const storedWeeks = (): Map<string, NewsWeek> =>
  new Map(
    db
      .select()
      .from(newsWeeks)
      .all()
      .map((r) => [r.weekStart, toWeek(r)]),
  );

/** The Monday of the New York trading week a trade opened in. */
export const tradeWeek = (openedAt: string) => {
  const t = Date.parse(openedAt);
  return weekStartOf(new Date(t + nyOffset(t)).toISOString());
};

/**
 * This week's USD high-impact news, fetched at most every 6 hours from the free ForexFactory
 * calendar and stored, so later weeks can be compared. Falls back to the stored week offline.
 */
export async function currentNewsWeek(): Promise<NewsWeek | null> {
  const thisWeek = weekStartOf(new Date().toISOString());
  const stored = db
    .select()
    .from(newsWeeks)
    .all()
    .find((r) => r.weekStart === thisWeek);
  // rows stored before forecasts were kept refetch once, so the banner can show them
  const hasForecast =
    !stored || stored.eventsJson === "[]" || stored.eventsJson.includes('"forecast"');
  if (stored && hasForecast && Date.now() - Date.parse(stored.fetchedAt) < FRESH_MS)
    return toWeek(stored);
  // Opt-out: stay offline and keep whatever week is already stored.
  if (externalMarketFetchDisabled()) return stored ? toWeek(stored) : null;
  try {
    const res = await fetch(FEED, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!res.ok) throw new Error(String(res.status));
    const events = (await res.json()) as CalendarEvent[];
    // the feed's week (it switches on Sunday): the Monday most of its events fall in
    const counts = new Map<string, number>();
    for (const e of events) {
      const w = weekStartOf(
        new Date(Date.parse(e.date) + nyOffset(Date.parse(e.date))).toISOString(),
      );
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    const weekStart = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? thisWeek;
    const week = newsWeek(events, weekStart);
    const row = {
      weekStart,
      typesJson: JSON.stringify(week.types),
      eventsJson: JSON.stringify(week.events),
      fetchedAt: new Date().toISOString(),
    };
    db.insert(newsWeeks)
      .values(row)
      .onConflictDoUpdate({ target: newsWeeks.weekStart, set: row })
      .run();
    return week;
  } catch {
    return stored ? toWeek(stored) : null;
  }
}
