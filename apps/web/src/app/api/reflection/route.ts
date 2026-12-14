import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { currentWeekKey, getWeekReflection, saveReflection } from "@/server/reflection";

/** GET ?period=2026-W48 (default: this week) -> the 3 questions with facts, saved answers, top leak. */
export const GET = handler((request: Request) =>
  ok(getWeekReflection(new URL(request.url).searchParams.get("period") ?? currentWeekKey())),
);

/** PUT { scope, period, key, answer?, choice? } -> the saved entry. */
export const PUT = handler(async (request: Request) =>
  ok(saveReflection(await readJsonBody<LooseBody>(request))),
);
