import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { importPropCsv } from "@/server/prop-csv";
export const POST = handler(async (request: Request) => {
  const body = await readJsonBody<LooseBody>(request, {
    maxBytes: 3 * 1024 * 1024,
    tooLargeMessage: "CSV request is too large.",
  });
  requireValue(
    body && typeof body.content === "string" && ["preview", "import"].includes(body.action),
    "Choose preview or import.",
  );
  return ok(importPropCsv(body.content, body.action === "preview"));
});
