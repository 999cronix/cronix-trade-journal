import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { insertExecutions, manualEntry, type ManualBody } from "@/server/executions";

/** Manual trade entry: the client sends raw fills (entry legs + exit legs). */
export const POST = handler(async (request: Request) => {
  const { accountId, rows, notes } = manualEntry(
    (await readJsonBody<LooseBody>(request)) as ManualBody,
  );
  return ok(insertExecutions(accountId, rows, "manual", notes));
});
