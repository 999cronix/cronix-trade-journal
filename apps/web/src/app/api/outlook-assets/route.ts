import { handler, ok } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { getCustomAssets, saveCustomAssets } from "@/server/outlook";

/** GET -> the assets the trader added; PUT { assets: [{ label, aliases }] } replaces them. */
export const GET = handler(() => ok({ assets: getCustomAssets() }));

export const PUT = handler(async (request: Request) => {
  const b = await readJsonBody<LooseBody>(request, { optional: true });
  return ok({ assets: saveCustomAssets(b.assets) });
});
