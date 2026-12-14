import { handler, ok, requireValue } from "@/server/api";
import { accountWatermark, listUploads } from "@/server/uploads";

/** GET /api/import/uploads?accountId= -> the account's CSV uploads and current watermark. */
export const GET = handler((request: Request) => {
  const accountId = new URL(request.url).searchParams.get("accountId") ?? "";
  requireValue(accountId, "accountId is required");
  return ok({ uploads: listUploads(accountId), watermark: accountWatermark(accountId) });
});
