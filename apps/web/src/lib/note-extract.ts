/**
 * Turns a spoken or typed trade note into journal fields. The model must quote the words
 * each suggestion rests on; a suggestion whose quote is not in the note is dropped, so
 * nothing is filled in that the trader did not say.
 */
import { EMOTIONS } from "./trade-plan";

export interface NoteSuggestions {
  emotion: { value: string; quote: string } | null;
  followedPlan: { value: boolean; quote: string } | null;
  mistakes: { value: string; quote: string }[];
  tags: { value: string; quote: string }[];
}

export const EXTRACT_SYSTEM = `You extract journal fields from a trader's note. You output JSON only. You never add anything the note does not say, and you respect negations ("didn't FOMO" is not FOMO).`;

export const extractTask = (
  notes: string,
  vocabulary: string[] = [],
) => `Read this trader's note about one trade and fill journal fields from it.
${
  vocabulary.length
    ? `Labels he already uses (reuse one when it fits instead of inventing a variant): ${JSON.stringify(vocabulary.slice(0, 80))}
`
    : ""
}
Return ONLY a JSON object, no prose:
{"emotion": {"value": one of ${JSON.stringify(EMOTIONS)}, "quote": "..."} or null,
 "followedPlan": {"value": true|false, "quote": "..."} or null,
 "mistakes": [{"value": "short mistake label", "quote": "..."}],
 "tags": [{"value": "short setup/confluence label", "quote": "..."}]}
Rules: every "quote" must be copied word for word from the note. Only fill a field the note clearly supports; otherwise null or []. Keep labels short (1-4 words) and in the note's language. At most 4 mistakes and 6 tags.

NOTE:
${notes}`;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Parse the model's answer and keep only suggestions whose quote really is in the note. */
export function parseExtraction(raw: string, notes: string): NoteSuggestions {
  const empty: NoteSuggestions = { emotion: null, followedPlan: null, mistakes: [], tags: [] };
  const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(json);
  } catch {
    return empty;
  }
  const text = norm(notes);
  const quoted = (v: unknown): v is { value: unknown; quote: string } =>
    !!v &&
    typeof v === "object" &&
    typeof (v as { quote?: unknown }).quote === "string" &&
    norm((v as { quote: string }).quote).length >= 3 &&
    text.includes(norm((v as { quote: string }).quote));
  const labels = (list: unknown, max: number) =>
    (Array.isArray(list) ? list : [])
      .filter(quoted)
      .filter(
        (x) => typeof x.value === "string" && x.value.trim().length > 0 && x.value.length <= 60,
      )
      .slice(0, max)
      .map((x) => ({ value: (x.value as string).trim(), quote: x.quote }));
  const e = data.emotion;
  const f = data.followedPlan;
  return {
    emotion:
      quoted(e) && typeof e.value === "string" && EMOTIONS.includes(e.value)
        ? { value: e.value, quote: e.quote }
        : null,
    followedPlan:
      quoted(f) && typeof f.value === "boolean" ? { value: f.value, quote: f.quote } : null,
    mistakes: labels(data.mistakes, 4),
    tags: labels(data.tags, 6),
  };
}
