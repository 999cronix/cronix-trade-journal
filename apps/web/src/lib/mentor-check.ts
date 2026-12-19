/**
 * Checks on a mentor answer that don't need a model: the shape (bullets, words, one "Next:"
 * line), invented numbers and citations of knowledge sections that were never sent.
 */
import { ungroundedNumbers } from "./grounding";

export interface AnswerShape {
  maxBullets: number;
  maxWords: number;
  /** the closing line every answer needs, e.g. "Next:"; null = optional */
  nextPrefix: string | null;
  /** fixed block labels, e.g. ["Keep:", "Fix:", "Next:"]: every line must start with one */
  blocks?: string[];
}

const CONTROL_TAGS =
  "knowledge|section|facts|task|trader_\\w+|question|analysis|answer|dictation|market_rules";
const CONTROL_TAG = new RegExp(`<\\s*/?\\s*(?:${CONTROL_TAGS})\\b[^>]*>`, "gi");

/**
 * Text the trader or an import wrote (note, question, calendar title, file or symbol name)
 * must not open or close a block of the prompt. Control tags are removed; other < > stay.
 */
export const escapePromptData = (text: string): string => text.replace(CONTROL_TAG, "");

const PREDICTION_QUESTIONS = [
  /\bwhere\s+(?:will|is|does|do\s+you\s+(?:think|see))\s+(?!(?:i|my|we|our)\b)[^?.!]*?\b(?:go(?:es|ing)?|head(?:s|ed|ing)?)\b/i,
  /\bdo\s+you\s+think\s+(?!(?:i|my|we|our)\b)[^?.!]*?\b(?:goes|go\s+to|will\s+(?:go|hit|reach|pump|dump)|hits|reaches|pumps|dumps)\b/i,
  /\bwill\s+(?!(?:i|my|we|our)\b)(?:the\s+)?\$?[a-z0-9!]{2,10}\s+(?:hit|reach|go\s+(?:to|up|down|higher|lower)|pump|dump|rise|fall|drop)\b/i,
  /\bwohin\s+(?:geht|läuft)\s+(?!(?:ich|mein)\w*\b)/i,
  /\bwird\s+(?!(?:ich|mein)\w*\b)[^?.!]*?\b(?:erreichen|steigen|fallen)\b/i,
];

/** A question about where price will go (036 p. 12), not one about the trader's own record. */
export const isPredictionQuestion = (question: string): boolean =>
  PREDICTION_QUESTIONS.some((pattern) => pattern.test(question));

/** Common abbreviations written in capitals: never instrument symbols. */
const ABBREVIATIONS = new Set(
  `FOMO TP SL BE RR PNL KB ICT PB NY UTC USD EUR GBP JPY CHF AUD CAD NZD AM PM OK ID FVG IFVG MSS BOS SMT POI HTF LTF EQ EQH EQL BSL SSL SFP CISD OTE POC VAH VAL HVN LVN CVD OBV AMD ORB VWAP ATR EMA SMA RSI MACD NFP CPI PPI PCE GDP FOMC FED ECB BOE BOJ ADHD ATH ATL ETF CEO PDF CSV API URL AI UI CET EST EDT PST YTD MTD WTD DCA ITM OTM IV OI IMO TBH NA`.split(
    /\s+/,
  ),
);

/** The tickers of the facts, with futures suffixes ("NQ1!") and digits taken off. */
const tickersOf = (facts: string) =>
  new Set(
    [...facts.matchAll(/\b[A-Z]{2,6}[0-9]{0,2}!?(?![\w-])/g)].map((m) =>
      m[0].replace(/[0-9]*!?$/, ""),
    ),
  );

/**
 * Ticker-looking words (2-6 capitals, optional digits or "!") of an answer that are neither a
 * common abbreviation nor a symbol the facts already name.
 */
function unknownSymbols(answer: string, facts: string): string[] {
  const known = [...tickersOf(facts)];
  const out = new Set<string>();
  for (const m of answer.matchAll(/\b[A-Z]{2,6}[0-9]{0,2}!?(?![\w-])/g)) {
    const word = m[0].replace(/[0-9]*!?$/, "");
    if (ABBREVIATIONS.has(word) || /^(TP|R|S)\d$/.test(m[0])) continue;
    if (!known.some((k) => k === word || k.startsWith(word) || word.startsWith(k))) out.add(m[0]);
  }
  return [...out];
}

/** The trader's own verdicts from lines like "Plan followed (trader's verdict): yes". */
const planVerdicts = (facts: string) =>
  new Set(
    [...facts.matchAll(/Plan followed[^:\n]*:\s*(yes|no|not judged)/gi)].map((m) =>
      m[1]!.toLowerCase(),
    ),
  );

const claims = (answer: string, verb: RegExp) =>
  [...answer.matchAll(verb)].some(
    (m) => !/(?:\bnot|n't|\bnever|\bno)\s+(?:\w+\s+)?$/i.test(answer.slice(0, m.index)),
  );

/**
 * The part of the model's output the trader sees: <answer>, never the <analysis>. A closing
 * "Next:" line written as a bullet or in bold is set as a plain line.
 */
export function answerOf(raw: string): string {
  const tagged = /<answer>([\s\S]*?)(?:<\/answer>|$)/.exec(raw);
  const text = tagged ? tagged[1]! : raw.replace(/<analysis>[\s\S]*?<\/analysis>/g, "");
  return (
    text
      .replace(/^\s*(?:[-•*]\s+)?\*{0,2}(Next(?: week)?:)\*{0,2}/gm, "$1")
      // the journal shows plain text
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .trim()
  );
}

const REFUSAL = /^(not judgeable|not enough data)\b/i;
const citeIds = (text: string) => [...text.matchAll(/\[KB:([\w-]+)\]/g)].map((m) => m[1]!);
const words = (text: string) =>
  text
    .replace(/\[KB:[\w-]+\]/g, "")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function checkAnswer(
  answer: string,
  opts: { facts: string; knowledgeText: string; knowledgeIds: string[]; shape: AnswerShape },
): { problems: string[]; unverified: number[] } {
  const problems: string[] = [];
  const { shape } = opts;
  const lines = answer.split("\n").map((l) => l.trim());
  const refusal = REFUSAL.test(answer);
  const bullets = lines.filter((l) => /^[-•*] /.test(l)).length;
  if (words(answer) > shape.maxWords)
    problems.push(`too long: ${words(answer)} words, the limit is ${shape.maxWords}`);
  if (!refusal && bullets > shape.maxBullets)
    problems.push(`${bullets} bullets, the limit is ${shape.maxBullets}`);
  if (!refusal && shape.nextPrefix) {
    const next = lines.filter((l) => l.startsWith(shape.nextPrefix!)).length;
    if (next !== 1) problems.push(`needs exactly one line starting "${shape.nextPrefix}"`);
  }
  if (shape.blocks && !refusal) {
    const stray = lines.filter(
      (l) => l && !shape.blocks!.some((b) => l.replace(/^[-•*] /, "").startsWith(b)),
    );
    if (stray.length) problems.push(`every line must start with ${shape.blocks.join(" / ")}`);
  }
  const unknown = citeIds(answer).filter((id) => !opts.knowledgeIds.includes(id));
  if (unknown.length) problems.push(`cites sections that were not given: ${unknown.join(", ")}`);
  if (/<analysis>|<\/?answer>/.test(answer)) problems.push("tags leaked into the answer");
  // numbers may come from the facts, or from the knowledge rules that were sent
  // counts matter here ("7 trades"), so only 0–2 pass without a source
  const unverified = ungroundedNumbers(answer, `${opts.facts}\n${opts.knowledgeText}`, 2);
  if (unverified.length) problems.push(`numbers not in the facts: ${unverified.join(", ")}`);
  // symbols and dates the facts never mention are invented too
  const symbols = unknownSymbols(answer, opts.facts);
  if (symbols.length) problems.push(`symbols not in the facts: ${symbols.join(", ")}`);
  const dates = [...new Set(answer.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [])].filter(
    (d) => !opts.facts.includes(d),
  );
  if (dates.length) problems.push(`dates not in the facts: ${dates.join(", ")}`);
  // "followed / broke the plan" must match the trader's own verdict
  const verdicts = planVerdicts(opts.facts);
  if (verdicts.size) {
    if (
      claims(answer, /\b(?:followed|kept to|stuck to)\s+(?:the|your|his)\s+plan\b/gi) &&
      !verdicts.has("yes")
    )
      problems.push("says the plan was followed, but the facts do not say so");
    if (
      claims(answer, /\b(?:broke|violated|ignored|abandoned)\s+(?:the|your|his)\s+plan\b/gi) &&
      !verdicts.has("no")
    )
      problems.push("says the plan was broken, but the facts do not say so");
  }
  return { problems, unverified };
}

/**
 * The sections the answer rests on, and the answer without the [KB:id] markers: the trader
 * reads short text, the sources are listed under it.
 */
export function citeTitles(answer: string, sections: { id: string; title: string }[]) {
  const byId = new Map(sections.map((s) => [s.id, s.title]));
  const used = [...new Set(citeIds(answer))].filter((id) => byId.has(id));
  const text = answer
    .replace(/\s*\[KB:[\w-]+\]/g, "")
    .replace(/[ \t]+([.,;:])/g, "$1")
    .trim();
  return { text, sources: used.map((id) => ({ id, title: byId.get(id)! })) };
}
