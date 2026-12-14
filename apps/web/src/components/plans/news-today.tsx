"use client";

import { CalendarClock, Search } from "lucide-react";
import type { NewsWeek } from "@/lib/news-weeks";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

const TZ = "Europe/Berlin";
const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(ms);
const time = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(
    new Date(iso),
  );
const dayName = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: TZ,
  }).format(new Date(iso));

/** Today's USD high-impact releases from the stored calendar, so a news day is never a surprise. */
export function NewsToday({ onSearch, compact }: { onSearch?: () => void; compact?: boolean }) {
  const { data } = useApi<{ week: NewsWeek | null }>("/api/news-week");
  const week = data?.week;
  if (!week)
    return data ? (
      <p className="rounded-lg border border-dashed p-3 text-meta text-muted-foreground">
        News calendar unavailable right now. Check it yourself before you trade.
      </p>
    ) : null;
  const now = Date.now();
  const events = week.events.filter((e) => !/holiday/i.test(e.title));
  const today = events.filter((e) => day(Date.parse(e.at)) === day(now));
  const next = events.find((e) => Date.parse(e.at) > now && !today.includes(e));
  const holiday = week.events.find(
    (e) => /holiday/i.test(e.title) && day(Date.parse(e.at)) === day(now),
  );

  return (
    <section
      aria-label="News today"
      className={cn("rounded-lg border bg-card", compact ? "p-3" : "p-4")}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-body font-semibold">
          {today.length ? `${today.length} news today` : "No high-impact news today"}
        </h2>
        <span className="text-meta text-muted-foreground">
          {week.types.filter((t) => t !== "Quiet").join(" · ") || "Quiet week"} · Berlin time
        </span>
        {onSearch && (
          <button
            type="button"
            onClick={onSearch}
            className="ml-auto inline-flex min-h-7 items-center gap-1 rounded-md px-2 text-meta text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-3" aria-hidden /> Search events
          </button>
        )}
      </div>
      {holiday && <p className="mt-1 text-meta text-amber-500">{holiday.title}: thin liquidity.</p>}
      {today.length > 0 && (
        <ul className="mt-3 divide-y text-body">
          {today.map((e) => {
            const past = Date.parse(e.at) < now;
            return (
              <li
                key={e.at + e.title}
                className={cn(
                  "flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-1.5",
                  past && "text-muted-foreground",
                )}
              >
                <span className="w-12 font-mono tabular-nums">{time(e.at)}</span>
                <span className="min-w-0 flex-1">{e.title}</span>
                <span className="font-mono text-meta tabular-nums text-muted-foreground">
                  fc {e.forecast || "—"} · prev {e.previous || "—"}
                </span>
                {past && <span className="text-meta text-muted-foreground">released</span>}
              </li>
            );
          })}
        </ul>
      )}
      {!today.length && next && (
        <p className="mt-1 text-meta text-muted-foreground">
          Next: {next.title}, {dayName(next.at)} {time(next.at)}
        </p>
      )}
    </section>
  );
}
