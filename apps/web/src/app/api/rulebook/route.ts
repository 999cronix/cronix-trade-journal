import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { getRulebook, patchRulebook, rulebookStatus } from "@/server/rulebook";

/** GET /api/rulebook?accountId=… -> { rulebook, status }: the rules and what they say right now. */
export const GET = handler((request: Request) => {
  const accountId = new URL(request.url).searchParams.get("accountId");
  return ok({ rulebook: getRulebook(), status: rulebookStatus(accountId || null) });
});

/** PUT { …fields, capReason? } -> the saved rulebook. Raising maxRiskPct needs capReason. */
export const PUT = handler(async (request: Request) => {
  const rulebook = patchRulebook(await readJsonBody<LooseBody>(request));
  return ok({ rulebook });
});
