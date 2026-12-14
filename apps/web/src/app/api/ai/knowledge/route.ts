import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { knowledgeBase } from "@/server/kb-index";
import { getSetting, setSetting } from "@/server/settings";

/** The trader's own rules for the mentor, and a summary of the built-in knowledge base. */
export const GET = handler(() => {
  const { sections } = knowledgeBase();
  return ok({
    knowledge: getSetting("aiKnowledge") ?? "",
    builtIn: { sections: sections.length, titles: sections.map((s) => s.title) },
  });
});

export const PUT = handler(async (request: Request) => {
  const { knowledge } = await readJsonBody<LooseBody>(request);
  requireValue(
    typeof knowledge === "string" && knowledge.length <= 30_000,
    "Your rules hold up to 30,000 characters.",
  );
  setSetting("aiKnowledge", knowledge);
  return ok({ saved: true });
});
