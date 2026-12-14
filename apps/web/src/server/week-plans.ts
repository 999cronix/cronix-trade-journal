import { eq } from "drizzle-orm";
import { db, weekPlans } from "@/db";
import { dayKeyOf } from "@cronix/journal-core";
import { weekStartOf } from "@/lib/news-weeks";
import { joinWeekTypes, parseWeekTypes, suggestWeekTypes, WEEK_TYPES } from "@/lib/week-plan";
import { requireValue } from "./api";
import { nowIso } from "./ids";
import { getTimeZone } from "./settings";
import { storedWeeks } from "./news-weeks";
import { finite, oneOf, text, validDate } from "./validation";

/** Monday of the week that contains today in the journal's time zone. */
export const currentWeekStart = () => weekStartOf(dayKeyOf(nowIso(), getTimeZone()));

/** The saved plan of the week (defaults when none), and what the stored news calendar suggests. */
export function getWeekPlan(weekStart: string) {
  requireValue(validDate(weekStart), "Invalid week.");
  const row = db.select().from(weekPlans).where(eq(weekPlans.weekStart, weekStart)).get();
  const news = storedWeeks().get(weekStart);
  return {
    plan: {
      weekStart,
      types: parseWeekTypes(row?.weekType ?? ""),
      riskPct: row?.riskPct ?? null,
      maxTrades: row?.maxTrades ?? null,
      note: row?.note ?? "",
    },
    suggested: suggestWeekTypes(weekStart, news?.types ?? []),
  };
}

/** Saves the fields present in `b` for the week; `weekStart` must be a Monday. */
export function saveWeekPlan(b: Record<string, unknown>) {
  requireValue(validDate(b.weekStart), "Invalid week.");
  requireValue(weekStartOf(b.weekStart) === b.weekStart, "A week starts on a Monday.");
  const current = getWeekPlan(b.weekStart).plan;
  let types: string[] = current.types;
  if (b.types !== undefined) {
    requireValue(
      Array.isArray(b.types) &&
        b.types.every((t) =>
          oneOf(
            t,
            WEEK_TYPES.map((w) => w.id),
          ),
        ),
      "Unknown week type.",
    );
    types = b.types as string[];
  }
  let riskPct = current.riskPct;
  if (b.riskPct !== undefined) {
    requireValue(
      b.riskPct === null || (finite(b.riskPct) && b.riskPct > 0 && b.riskPct <= 100),
      "Risk for the week must be above 0 and at most 100.",
    );
    riskPct = b.riskPct as number | null;
  }
  let maxTrades = current.maxTrades;
  if (b.maxTrades !== undefined) {
    requireValue(
      b.maxTrades === null ||
        (typeof b.maxTrades === "number" &&
          Number.isInteger(b.maxTrades) &&
          b.maxTrades >= 1 &&
          b.maxTrades <= 100),
      "Max trades must be a whole number from 1 to 100.",
    );
    maxTrades = b.maxTrades as number | null;
  }
  let note = current.note;
  if (b.note !== undefined) {
    requireValue(text(b.note, 1000), "The note is too long.");
    note = (b.note as string).trim();
  }
  const row = {
    weekStart: b.weekStart,
    weekType: joinWeekTypes(types),
    riskPct,
    maxTrades,
    note,
    updatedAt: nowIso(),
  };
  db.insert(weekPlans)
    .values(row)
    .onConflictDoUpdate({ target: weekPlans.weekStart, set: row })
    .run();
  return getWeekPlan(b.weekStart);
}
