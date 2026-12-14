import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { marketRulesPayload, setRuleStatus } from "@/server/market-rules";

/** GET -> the rules with status and track record, the states Felix set, the Wyckoff phases. */
export const GET = handler(() => ok(marketRulesPayload()));

/** PUT { ruleId, status: draft|approved|rejected, note? } -> the decision, dated. */
export const PUT = handler(async (request: Request) => {
  const b = await readJsonBody<LooseBody>(request);
  return ok({ decision: setRuleStatus(b.ruleId, b.status, b.note) });
});
