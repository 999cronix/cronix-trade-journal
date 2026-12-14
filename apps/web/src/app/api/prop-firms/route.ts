import { handler, ok, bad } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { propData, propHistory, mutateProp, PropConflict } from "@/server/prop-firms";
export const GET = handler((request: Request) => {
  const params = new URL(request.url).searchParams;
  return ok(
    params.has("history")
      ? { history: propHistory(params.get("type") ?? "", params.get("history")!) }
      : propData(),
  );
});
export const POST = handler(async (request: Request) => {
  const body = await readJsonBody<LooseBody>(request, {
    maxBytes: 32_000,
    tooLargeMessage: "Tracker requests must be smaller than 32 KB.",
  });
  try {
    return ok(mutateProp(body));
  } catch (error) {
    if (error instanceof PropConflict) return bad(error.message, 409);
    throw error;
  }
});
