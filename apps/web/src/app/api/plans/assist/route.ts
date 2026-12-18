import { dayKeyOf } from "@cronix/journal-core";
import { eq } from "drizzle-orm";
import { db, sessionRoutines } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import { aiConfigured, runAi } from "@/server/ai";
import { aiErrorStatus } from "@/lib/ai-settings";
import { assetsFor } from "@/lib/outlook-assets";
import {
  ASSIST_MAX_CHARS,
  ASSIST_SYSTEM,
  assistTask,
  fallbackParse,
  parseAssist,
  type AssistResult,
} from "@/lib/plan-assist";
import { evaluateRules, type AssistContext } from "@/lib/plan-assist-rules";
import { weekStartOf } from "@/lib/news-weeks";
import { nowIso } from "@/server/ids";
import { getCustomAssets } from "@/server/outlook";
import { getRulebook, rulebookStatus } from "@/server/rulebook";
import { getDefaultAccountId, getTimeZone } from "@/server/settings";
import { storedWeeks } from "@/server/news-weeks";

const ASSIST_MIN_INTERVAL_MS = 2000;
let lastAssistAt = 0;

/** The trader's own context for the rules: rulebook, day state, events today, account equity. */
function buildContext(): AssistContext {
  const timeZone = getTimeZone();
  const today = dayKeyOf(nowIso(), timeZone);
  const routine = db.select().from(sessionRoutines).where(eq(sessionRoutines.date, today)).get();
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const events = (storedWeeks().get(weekStartOf(today))?.events ?? [])
    .filter((e) => dayKeyOf(e.at, timeZone) === today && !/holiday/i.test(e.title))
    .map((e) => ({ name: e.title, time: time.format(new Date(e.at)) }));
  return {
    rulebook: getRulebook(),
    equity: rulebookStatus(getDefaultAccountId()).equity,
    stateBefore: routine?.stateBefore ?? "",
    events,
  };
}

/**
 * POST { text } -> plan drafts read from a dictated or pasted text, each with at most three
 * questions (R-01..R-17) and the marks that did not fit. The model only structures the text; a
 * value without a quote in the text is dropped. Without AI, or when it fails, an offline parser
 * reads the text. Nothing is saved, finished or executed here; the text is not stored or logged.
 */
export const POST = handler(async (request: Request) => {
  // Mini rate limit: one request per 2 s (each one can start up to two AI runs).
  const now = Date.now();
  if (process.env.NODE_ENV !== "test" && now - lastAssistAt < ASSIST_MIN_INTERVAL_MS)
    return bad("Please wait a moment before asking again.", 429);
  lastAssistAt = now;
  const body = await readJsonBody(request);
  requireValue(
    Object.keys(body).every((key) => key === "text"),
    "Unknown field",
  );
  const text = typeof body.text === "string" ? body.text.trim() : "";
  requireValue(text.length >= 10, "Write or dictate the plan first.");
  requireValue(text.length <= ASSIST_MAX_CHARS, `At most ${ASSIST_MAX_CHARS} characters.`);

  const extra = getCustomAssets();
  const assets = assetsFor("weekly", extra).map((a) => a.label);
  let result: AssistResult | null = null;
  let source: "ai" | "fallback" = "ai";
  let notice = "";
  if (aiConfigured()) {
    for (let attempt = 0; attempt < 2 && !result; attempt++) {
      let answer: string;
      try {
        answer = await runAi(assistTask(text, assets), 3000, ASSIST_SYSTEM, {
          signal: request.signal,
        });
      } catch (error) {
        const status = aiErrorStatus(error);
        if (status) return bad((error as Error).message, status);
        notice = "The AI could not be reached. This is the offline read.";
        break;
      }
      result = parseAssist(answer, text, extra);
    }
    if (!result && !notice) notice = "The AI answer was unreadable. This is the offline read.";
  } else notice = "AI is off. This is the offline read.";
  if (!result) {
    result = fallbackParse(text, extra);
    source = "fallback";
  }
  if (result.plans.length === 0) notice = "Could not structure the text. Fill the plan by hand.";

  const ctx = buildContext();
  return ok({
    source,
    ...(notice ? { notice } : {}),
    injectionFlags: result.injectionFlags,
    assets,
    ctx,
    plans: result.plans.map((draft) => ({ draft, ...evaluateRules(draft, ctx) })),
  });
});
