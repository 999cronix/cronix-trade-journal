import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { currentWeekStart, getWeekPlan, saveWeekPlan } from "@/server/week-plans";

/** GET ?weekStart=2026-10-12 (default: this week) -> { plan, suggested }. */
export const GET = handler((request: Request) =>
  ok(getWeekPlan(new URL(request.url).searchParams.get("weekStart") ?? currentWeekStart())),
);

/** PUT { weekStart, types?, riskPct?, maxTrades?, note? } -> the saved { plan, suggested }. */
export const PUT = handler(async (request: Request) =>
  ok(saveWeekPlan(await readJsonBody<LooseBody>(request))),
);
