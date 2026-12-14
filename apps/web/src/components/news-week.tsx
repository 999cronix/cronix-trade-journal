"use client";

import { CalendarClock } from "lucide-react";
import { useApi } from "@/lib/use-api";
import type { NewsWeek } from "@/lib/news-weeks";

const when = new Intl.DateTimeFormat("de-DE", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Berlin",
});

/** This week's USD high-impact releases, so an NFP or FOMC week is never a surprise. */
export function NewsWeekBar() {
  const { data } = useApi<{ week: NewsWeek | null }>("/api/news-week");
  const week = data?.week;
  if (!week) return null;
  const high = week.events.filter((e) => !/holiday/i.test(e.title));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-meta">
      <span className="flex items-center gap-1.5 font-semibold">
        <CalendarClock className="size-3.5 text-muted-foreground" />
        {week.types.join(" · ")} week
      </span>
      {high.map((e) => (
        <span key={e.at + e.title} className="text-muted-foreground">
          <span className="font-mono text-foreground">{when.format(new Date(e.at))}</span> {e.title}
        </span>
      ))}
      {!high.length && <span className="text-muted-foreground">No USD high-impact news.</span>}
    </div>
  );
}
