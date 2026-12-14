import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { recordObservation } from "@/server/market-rules";

/** POST { ruleId, symbol, kind: "seen" | "worked", note? } -> counts one observation. */
export const POST = handler(async (request: Request) => {
  recordObservation(await readJsonBody<LooseBody>(request));
  return ok({ saved: true });
});
