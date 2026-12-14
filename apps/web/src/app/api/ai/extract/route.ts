import { bad, handler, ok } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import { runAi } from "@/server/ai";
import { getTradeByKey, queryTrades } from "@/server/trades-query";
import { aiErrorStatus } from "@/lib/ai-settings";
import { escapePromptData } from "@/lib/mentor-check";
import { EXTRACT_SYSTEM, extractTask, parseExtraction } from "@/lib/note-extract";

/** POST { key } -> journal fields suggested from the trade's own note, each with its quote. */
export const POST = handler(async (request: Request) => {
  const { key } = await readJsonBody(request);
  if (typeof key !== "string" || !key) return bad("key is required");
  const row = getTradeByKey(key);
  if (!row) return bad("Trade not found", 404);
  const notes = (row.notes ?? "").trim();
  if (notes.length < 10) return bad("Write or dictate a note first.");
  // his own tags and mistakes, so the same thing gets the same label every time
  const vocabulary = [
    ...new Set(
      queryTrades({}).trades.flatMap((t) => [
        ...(t.annotations?.tags ?? []),
        ...(t.annotations?.mistakes ?? []),
      ]),
    ),
  ];
  let answer: string;
  try {
    answer = await runAi(
      extractTask(
        escapePromptData(notes.slice(0, 8000)),
        vocabulary.map((label) => escapePromptData(label)),
      ),
      1200,
      EXTRACT_SYSTEM,
      { signal: request.signal },
    );
  } catch (error) {
    const status = aiErrorStatus(error);
    if (status) return bad((error as Error).message, status);
    throw error;
  }
  // only suggestions whose quote is really in the note survive
  const suggestions = parseExtraction(answer, notes);
  // nothing the trade already has
  const has = (json: string | null) =>
    new Set((JSON.parse(json ?? "[]") as string[]).map((s) => s.toLowerCase()));
  const tags = has(row.tagsJson);
  const mistakes = has(row.mistakesJson);
  return ok({
    ...suggestions,
    tags: suggestions.tags.filter((t) => !tags.has(t.value.toLowerCase())),
    mistakes: suggestions.mistakes.filter((m) => !mistakes.has(m.value.toLowerCase())),
  });
});
