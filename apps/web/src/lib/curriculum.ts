/**
 * Types and validator for `knowledge/curriculum.json` (the Learn page's content). Pure: no file
 * access, no DB, so the server, the page and the tests share it. Ids in the file never change.
 */

export const REPLAY_SYMBOLS = ["US100", "US500", "XAUUSD"] as const;
export const EXERCISE_TYPES = ["replay", "journal", "reflection", "teachback"] as const;
export const COMPLETE_WEEKS = 12;
export const COMPLETE_UNITS = 72;
export const MAX_TOPIC = 128;
/** Playbook templates K1 to K11 (K12, the spot tranche, is not built). */
export const PLAYBOOK_REFS = /^K([1-9]|1[01])$/;

export type ExerciseType = (typeof EXERCISE_TYPES)[number];

export interface CurriculumWeek {
  /** "w01" */
  id: string;
  title: string;
  /** Topic ids "L-T41" (1 to 128) */
  topics: string[];
}

export interface CurriculumCard {
  /** "<unit id>-c<n>", e.g. "w01-2-c1" */
  id: string;
  q: string;
  a: string;
  source: string;
}

export interface CurriculumExercise {
  type: ExerciseType;
  prompt: string;
  /** Replay only: US100, US500 or XAUUSD. Empty for the other types. */
  symbols: string[];
}

export interface CurriculumUnit {
  /** "w01-3" (micro, Mon-Fri = 1-5) or "w01-b" (week block) */
  id: string;
  week: string;
  kind: "micro" | "block";
  /** 1-5 for micro units, null for blocks */
  day: 1 | 2 | 3 | 4 | 5 | null;
  title: string;
  goal: string;
  minutes: number;
  topics: string[];
  /** SA = Stefan said, PA = the PDF says */
  coreIdea: { by: "SA" | "PA"; text: string };
  sources: string[];
  /** 2-3 for micro units, none for blocks */
  cards: CurriculumCard[];
  exercises: CurriculumExercise[];
  /** Earlier unit ids that must be at least "done" */
  prereq: string[];
  /** "K1".."K11" or null */
  playbookRef: string | null;
  /** Blocks only: minimum replay self-count and quota. null for micro units. */
  v3: { total: number; ratio: number } | null;
  /** Section ids of apps/web/knowledge/mentor.md that belong to this unit */
  mentorSections: string[];
}

export interface Curriculum {
  version: number;
  weeks: CurriculumWeek[];
  /** In learning order: per week the micro units 1-5, then the block */
  units: CurriculumUnit[];
}

export type CurriculumResult =
  { ok: true; curriculum: Curriculum } | { ok: false; errors: string[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const topicOk = (v: unknown) => {
  const m = typeof v === "string" ? /^L-T([1-9]\d{0,2})$/.exec(v) : null;
  return m !== null && Number(m[1]) <= MAX_TOPIC;
};

/**
 * Checks every week, unit, card and exercise against the schema. With `complete`, the file must
 * also hold the whole programme: 12 weeks, 72 units (5 micro units and 1 block per week).
 */
export function validateCurriculum(
  input: unknown,
  options: { complete?: boolean } = {},
): CurriculumResult {
  const errors: string[] = [];
  const err = (message: string) => errors.push(message);
  if (!isObject(input)) return { ok: false, errors: ["curriculum must be an object"] };
  if (!isInt(input.version) || input.version < 1) err("version must be a positive integer");
  const weeks = Array.isArray(input.weeks) ? input.weeks : null;
  const units = Array.isArray(input.units) ? input.units : null;
  if (!weeks || weeks.length === 0) err("weeks must be a non-empty list");
  if (!units || units.length === 0) err("units must be a non-empty list");
  if (!weeks || !units) return { ok: false, errors };

  const weekIds = new Set<string>();
  let lastWeek = "";
  for (const [i, w] of weeks.entries()) {
    const at = `weeks[${i}]`;
    if (!isObject(w)) {
      err(`${at} must be an object`);
      continue;
    }
    if (typeof w.id !== "string" || !/^w(0[1-9]|1[0-2])$/.test(w.id))
      err(`${at}.id must be w01..w12`);
    else if (weekIds.has(w.id)) err(`duplicate week id ${w.id}`);
    else {
      if (lastWeek !== "" && w.id < lastWeek) err(`weeks must be in ascending order (${w.id})`);
      lastWeek = w.id;
      weekIds.add(w.id);
    }
    if (!nonEmpty(w.title)) err(`${at}.title is empty`);
    if (!Array.isArray(w.topics) || w.topics.length === 0 || !w.topics.every(topicOk))
      err(`${at}.topics must be a non-empty list of topics L-T1..L-T${MAX_TOPIC}`);
  }

  const unitIndex = new Map<string, number>();
  let lastKey = "";
  const cardIds = new Set<string>();
  const micro = new Map<string, number>();
  const blocks = new Map<string, number>();
  for (const [i, u] of units.entries()) {
    if (!isObject(u)) {
      err(`units[${i}] must be an object`);
      continue;
    }
    const id = typeof u.id === "string" ? u.id : "";
    const at = id ? `unit ${id}` : `units[${i}]`;
    const match = /^(w(0[1-9]|1[0-2]))-([1-5]|b)$/.exec(id);
    if (!match) err(`${at}: id must look like w01-3 or w01-b`);
    else {
      // Per week the micro units 1-5 come first, the block "b" last ("6" sorts after "5").
      const key = `${match[1]}-${match[3] === "b" ? "6" : match[3]}`;
      if (key <= lastKey) err(`${at}: units must be in order: per week -1 to -5, then -b`);
      lastKey = key;
    }
    if (id && unitIndex.has(id)) err(`duplicate unit id ${id}`);
    else if (id) unitIndex.set(id, i);
    const block = match?.[3] === "b";
    if (match && u.week !== match[1]) err(`${at}: week must be ${match[1]}`);
    if (!weekIds.has(String(u.week))) err(`${at}: week ${String(u.week)} is not in weeks`);
    if (u.kind !== (block ? "block" : "micro"))
      err(`${at}: kind must be ${block ? "block" : "micro"}`);
    if (match) {
      if (block) blocks.set(match[1]!, (blocks.get(match[1]!) ?? 0) + 1);
      else micro.set(match[1]!, (micro.get(match[1]!) ?? 0) + 1);
    }
    if (block ? u.day !== null : u.day !== Number(match?.[3]))
      err(`${at}: day must be ${block ? "null" : String(match?.[3])}`);
    if (!nonEmpty(u.title)) err(`${at}: title is empty`);
    if (!nonEmpty(u.goal)) err(`${at}: goal is empty`);
    const minutesOk =
      isInt(u.minutes) &&
      (block ? u.minutes >= 60 && u.minutes <= 90 : u.minutes >= 1 && u.minutes <= 10);
    if (!minutesOk) err(`${at}: minutes must be ${block ? "60 to 90" : "1 to 10"}`);
    if (!Array.isArray(u.topics) || u.topics.length === 0 || !u.topics.every(topicOk))
      err(`${at}: topics must be a non-empty list of topics L-T1..L-T${MAX_TOPIC}`);
    const idea = u.coreIdea;
    if (!isObject(idea) || (idea.by !== "SA" && idea.by !== "PA") || !nonEmpty(idea.text))
      err(`${at}: coreIdea needs by (SA or PA) and text`);
    if (!Array.isArray(u.sources) || u.sources.length === 0 || !u.sources.every(nonEmpty))
      err(`${at}: sources must be a non-empty list of strings`);

    const cards = Array.isArray(u.cards) ? u.cards : null;
    if (!cards) err(`${at}: cards must be a list`);
    else {
      if (block && cards.length > 0) err(`${at}: a block has no cards`);
      if (!block && (cards.length < 2 || cards.length > 3))
        err(`${at}: a micro unit needs 2 to 3 cards`);
      for (const [j, c] of cards.entries()) {
        const cat = `${at}: card[${j}]`;
        if (!isObject(c)) {
          err(`${cat} must be an object`);
          continue;
        }
        if (
          typeof c.id !== "string" ||
          !c.id.startsWith(`${id}-c`) ||
          !/^[1-9]$/.test(c.id.slice(id.length + 2))
        )
          err(`${cat}: card id must look like ${id}-c1`);
        else if (cardIds.has(c.id)) err(`duplicate card id ${c.id}`);
        else cardIds.add(c.id);
        if (!nonEmpty(c.q)) err(`${cat}: q is empty`);
        if (!nonEmpty(c.a)) err(`${cat}: a is empty`);
        if (!nonEmpty(c.source)) err(`${cat}: source is empty`);
      }
    }

    const exercises = Array.isArray(u.exercises) ? u.exercises : null;
    if (!exercises) err(`${at}: exercises must be a list`);
    else {
      for (const [j, e] of exercises.entries()) {
        const eat = `${at}: exercise[${j}]`;
        if (!isObject(e)) {
          err(`${eat} must be an object`);
          continue;
        }
        if (!EXERCISE_TYPES.includes(e.type as ExerciseType))
          err(`${eat}: exercise type must be one of ${EXERCISE_TYPES.join(", ")}`);
        if (!nonEmpty(e.prompt)) err(`${eat}: prompt is empty`);
        const symbols = Array.isArray(e.symbols) ? e.symbols : null;
        if (!symbols) err(`${eat}: symbols must be a list`);
        else {
          for (const s of symbols)
            if (!(REPLAY_SYMBOLS as readonly unknown[]).includes(s))
              err(`${eat}: symbol ${String(s)} is not US100, US500 or XAUUSD`);
          if (e.type === "replay" && symbols.length === 0)
            err(`${eat}: a replay exercise needs a symbol`);
          if (e.type !== "replay" && symbols.length > 0)
            err(`${eat}: only replay exercises have symbols`);
        }
      }
      if (block && !exercises.some((e) => isObject(e) && e.type === "teachback"))
        err(`${at}: a block needs a teachback exercise`);
    }

    const prereq = Array.isArray(u.prereq) ? u.prereq : null;
    if (!prereq || !prereq.every((p) => typeof p === "string"))
      err(`${at}: prereq must be a list of unit ids`);
    else
      for (const p of prereq) {
        const at2 = unitIndex.get(p as string);
        if (at2 === undefined || at2 >= i)
          err(`${at}: prereq ${p as string} must be an earlier unit in the file`);
      }

    if (
      u.playbookRef !== null &&
      !(typeof u.playbookRef === "string" && PLAYBOOK_REFS.test(u.playbookRef))
    )
      err(`${at}: playbookRef must be null or K1..K11`);

    const v3 = u.v3;
    if (block) {
      if (
        !isObject(v3) ||
        !isInt(v3.total) ||
        v3.total < 1 ||
        typeof v3.ratio !== "number" ||
        !(v3.ratio > 0 && v3.ratio <= 1)
      )
        err(`${at}: a block needs v3 {total >= 1, 0 < ratio <= 1}`);
    } else if (v3 !== null) err(`${at}: a micro unit has v3 null`);

    if (!Array.isArray(u.mentorSections) || !u.mentorSections.every(nonEmpty))
      err(`${at}: mentorSections must be a list of section ids`);
  }

  if (options.complete) {
    if (weeks.length !== COMPLETE_WEEKS) err(`complete curriculum needs ${COMPLETE_WEEKS} weeks`);
    if (units.length !== COMPLETE_UNITS) err(`complete curriculum needs ${COMPLETE_UNITS} units`);
    for (const w of weekIds) {
      if (micro.get(w) !== 5) err(`week ${w} needs 5 micro units`);
      if (blocks.get(w) !== 1) err(`week ${w} needs one block`);
    }
  }
  return errors.length
    ? { ok: false, errors }
    : { ok: true, curriculum: input as unknown as Curriculum };
}
