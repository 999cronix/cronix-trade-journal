import { handler, ok } from "@/server/api";
import { searchNewsEvents } from "@/lib/news-weeks";
import { storedWeeks } from "@/server/news-weeks";
import { listEvents } from "@/server/outlook";

/**
 * GET /api/news-events?q=nfp -> every stored release of that event (date, forecast, previous)
 * plus the trader's own notes for it, newest first.
 */
export const GET = handler((request: Request) => {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return ok({
    releases: searchNewsEvents([...storedWeeks().values()], q),
    notes: listEvents(q),
  });
});
