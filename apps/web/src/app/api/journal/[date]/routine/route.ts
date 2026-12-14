import { and, desc, eq, lt, ne } from "drizzle-orm";
import { dayKeyOf } from "@cronix/journal-core";
import { db, sessionRoutines } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { nowIso } from "@/server/ids";
import { getTimeZone } from "@/server/settings";
import { readJsonBody, text, type LooseBody } from "@/server/validation";
import { EMOTIONS, MARKET_PHASES } from "@/lib/trade-plan";
import { ALL_STATE_REASONS } from "@/lib/inline-review";

type Params = { params: Promise<{ date: string }> };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const STATES = ["", "green", "yellow", "red"];
const CLARITIES = ["", "clear", "mixed", "unclear"];

/**
 * GET -> the day's routine (empty fields when not written yet). `date` may be "today" in the
 * journal's time zone. `today` says which day that is; `suggestion` is the latest "Tomorrow" the
 * trader wrote on an earlier day, offered as this day's bias (WB-22).
 */
export const GET = handler(async (_request: Request, { params }: Params) => {
  const { date: asked } = await params;
  const today = dayKeyOf(nowIso(), getTimeZone());
  const date = asked === "today" ? today : asked;
  if (!DAY.test(date)) return bad("date must be YYYY-MM-DD");
  const row = db.select().from(sessionRoutines).where(eq(sessionRoutines.date, date)).get();
  const earlier = db
    .select({ date: sessionRoutines.date, tomorrow: sessionRoutines.tomorrow })
    .from(sessionRoutines)
    .where(and(lt(sessionRoutines.date, date), ne(sessionRoutines.tomorrow, "")))
    .orderBy(desc(sessionRoutines.date))
    .get();
  return ok({
    today,
    suggestion: earlier && earlier.tomorrow.trim() ? earlier : null,
    routine: row ?? {
      date,
      bias: "",
      levels: "",
      maxTrades: null,
      phase: "",
      followed: null,
      emotion: "",
      tomorrow: "",
      stateBefore: "",
      stateReason: "",
      clarity: "",
      scenarios: "",
      maxRisk: null,
      planBreak: "",
      notradeWaited: null,
      notradeNote: "",
      updatedAt: null,
    },
  });
});

/** PUT -> save the day's routine. */
export const PUT = handler(async (request: Request, { params }: Params) => {
  const { date } = await params;
  if (!DAY.test(date)) return bad("date must be YYYY-MM-DD");
  const b = await readJsonBody<LooseBody>(request);
  requireValue(text(b.bias, 2000) && text(b.levels, 5000) && text(b.tomorrow, 5000), "Too long.");
  requireValue(
    b.maxTrades === null ||
      (Number.isInteger(b.maxTrades) && b.maxTrades >= 0 && b.maxTrades <= 50),
    "Max trades must be 0–50.",
  );
  requireValue(b.phase === "" || MARKET_PHASES.includes(b.phase), "Invalid market phase.");
  requireValue(b.emotion === "" || EMOTIONS.includes(b.emotion), "Invalid emotion.");
  requireValue(b.followed === null || typeof b.followed === "boolean", "Invalid answer.");
  const stateBefore = b.stateBefore ?? "";
  const stateReason = b.stateReason ?? "";
  const clarity = b.clarity ?? "";
  const scenarios = b.scenarios ?? "";
  const planBreak = b.planBreak ?? "";
  const notradeNote = b.notradeNote ?? "";
  const maxRisk = b.maxRisk ?? null;
  const notradeWaited = b.notradeWaited ?? null;
  requireValue(STATES.includes(stateBefore), "Invalid state.");
  requireValue(stateReason === "" || ALL_STATE_REASONS.includes(stateReason), "Invalid reason.");
  requireValue(CLARITIES.includes(clarity), "Invalid context.");
  requireValue(text(scenarios, 5000) && text(notradeNote, 1000), "Too long.");
  requireValue(text(planBreak, 300), "The plan break is limited to 300 characters.");
  requireValue(
    maxRisk === null || (typeof maxRisk === "number" && maxRisk > 0 && maxRisk <= 1e9),
    "Max risk must be a positive amount.",
  );
  requireValue(notradeWaited === null || typeof notradeWaited === "boolean", "Invalid answer.");
  const row = {
    date,
    bias: b.bias,
    levels: b.levels,
    maxTrades: b.maxTrades,
    phase: b.phase,
    followed: b.followed,
    emotion: b.emotion,
    tomorrow: b.tomorrow,
    stateBefore,
    stateReason,
    clarity,
    scenarios,
    maxRisk,
    planBreak,
    notradeWaited,
    notradeNote,
    updatedAt: nowIso(),
  };
  db.insert(sessionRoutines)
    .values(row)
    .onConflictDoUpdate({ target: sessionRoutines.date, set: row })
    .run();
  return ok({ saved: true });
});
