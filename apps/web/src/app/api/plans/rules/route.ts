import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { setSetting } from "@/server/settings";
import { validRules } from "@/server/plans";

/** PUT /api/plans/rules -> replace the rules shown on every trade plan. */
export const PUT = handler(async (request: Request) => {
  const { rules } = await readJsonBody<LooseBody>(request);
  requireValue(validRules(rules), "Rules must be a list of short texts.");
  const clean = rules.map((r) => r.trim()).filter(Boolean);
  setSetting("planRules", JSON.stringify(clean));
  return ok({ rules: clean });
});
