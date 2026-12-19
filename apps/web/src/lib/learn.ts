/**
 * The Learn page's logic: card schedule, daily selection, "understood", today's unit. Pure and
 * deterministic (dates are YYYY-MM-DD strings in the journal's display timezone), no DB, no UI.
 */
import type { Curriculum, CurriculumUnit } from "./curriculum";

/** Days after the anchor date (first learning or last reset): a rule of thumb, not a study result. */
export const OFFSETS = [1, 3, 7, 21, 60] as const;
export const DAILY_LIMIT = 5;
/** "Knew it" counts toward "understood" only with this many days since the last rating. */
export const GOOD_GAP_DAYS = 3;
export const UNDERSTOOD_STREAK = 2;
export const TEACH_BACK_MAX = 600;
export const ANSWER_MAX = 500;
export const DEFAULT_BLOCK_WEEKDAY = 6; // Saturday (0 = Sunday)

export type Answer = "knew" | "partly" | "no";
export type CardStatus = "scheduled" | "understood";
export type UnitStatus = "open" | "done" | "understood" | "skipped";

export interface CardState {
  id: string;
  status: CardStatus;
  anchorDate: string;
  /** 0 to 4 for +1, +3, +7, +21, +60 */
  stage: number;
  /** null = nothing planned (finished) */
  dueDate: string | null;
  lastReviewDate: string | null;
  lastAnswer: Answer | null;
  goodStreak: number;
}

export interface UnitState {
  status: UnitStatus;
  teachBack: string;
  replayHits: number | null;
  replayTotal: number | null;
}

const DAY = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;

export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY).toISOString().slice(0, 10);
}

/** Weekday of a date (0 = Sunday) equals the block-day setting. */
export const blockDayHit = (date: string, weekday: number) =>
  new Date(`${date}T12:00:00Z`).getUTCDay() === weekday;

/** A card the day its unit was marked done: first review tomorrow. */
export const newCard = (id: string, doneDate: string): CardState => ({
  id,
  status: "scheduled",
  anchorDate: doneDate,
  stage: 0,
  dueDate: addDays(doneDate, 1),
  lastReviewDate: null,
  lastAnswer: null,
  goodStreak: 0,
});

/** One rating on day `today`. Never returns a due date in the past. */
export function rateCard(card: CardState, answer: Answer, today: string): CardState {
  const base = { ...card, lastAnswer: answer, lastReviewDate: today };
  if (answer === "no")
    return {
      ...base,
      stage: 0,
      anchorDate: today,
      dueDate: addDays(today, 1),
      goodStreak: 0,
      status: "scheduled",
    };
  if (answer === "partly")
    return { ...base, dueDate: addDays(today, 1), goodStreak: 0, status: "scheduled" };
  const spaced =
    card.lastReviewDate === null ||
    dayNumber(today) - dayNumber(card.lastReviewDate) >= GOOD_GAP_DAYS;
  const goodStreak = card.goodStreak + (spaced ? 1 : 0);
  if (card.stage >= OFFSETS.length - 1)
    return { ...base, goodStreak, dueDate: null, status: "understood" };
  const stage = card.stage + 1;
  const dueDate = [addDays(card.anchorDate, OFFSETS[stage]!), addDays(today, 1)].sort().at(-1)!;
  return {
    ...base,
    stage,
    dueDate,
    goodStreak,
    status: goodStreak >= UNDERSTOOD_STREAK ? "understood" : "scheduled",
  };
}

/** Up to `limit` due cards: due date, then stage, then id. The rest wait without penalty. */
export function dueCards(cards: CardState[], today: string, limit = DAILY_LIMIT) {
  const due = cards
    .filter((c) => c.dueDate !== null && c.dueDate <= today)
    .sort(
      (a, b) =>
        a.dueDate!.localeCompare(b.dueDate!) || a.stage - b.stage || a.id.localeCompare(b.id),
    );
  return { shown: due.slice(0, limit), waiting: Math.max(0, due.length - limit) };
}

/** Micro unit: done and all own cards understood (V1). Block: V1 for the week, V2 and V3. */
export function unitUnderstood(
  unit: CurriculumUnit,
  curriculum: Curriculum,
  cards: Map<string, CardState>,
  state: UnitState,
): boolean {
  if (state.status !== "done" && state.status !== "understood") return false;
  const understood = (ids: string[]) =>
    ids.length > 0 && ids.every((id) => cards.get(id)?.status === "understood");
  if (unit.kind === "micro") return understood(unit.cards.map((c) => c.id));
  const weekCards = curriculum.units
    .filter((u) => u.week === unit.week && u.kind === "micro")
    .flatMap((u) => u.cards.map((c) => c.id));
  if (!understood(weekCards)) return false; // V1
  if (state.teachBack.trim() === "") return false; // V2
  const v3 = unit.v3;
  const { replayHits: hits, replayTotal: total } = state;
  if (!v3 || hits === null || total === null) return false;
  return total >= v3.total && hits / total >= v3.ratio; // V3
}

const doneLike = (s: UnitStatus | undefined) => s === "done" || s === "understood";

/**
 * The first open unit in file order whose prereqs are done. Micro units come first; the week block
 * takes over when the micro units are finished or when today is the block weekday.
 */
export function todaysUnit(
  curriculum: Curriculum,
  states: Record<string, { status: UnitStatus } | undefined>,
  today: string,
  blockWeekday: number,
): CurriculumUnit | null {
  const status = (id: string) => states[id]?.status ?? "open";
  const available = (u: CurriculumUnit) =>
    status(u.id) === "open" && u.prereq.every((p) => doneLike(states[p]?.status));
  const first = curriculum.units.find(available);
  if (!first || first.kind === "block") return first ?? null;
  const block = curriculum.units.find(
    (u) => u.kind === "block" && u.week === first.week && available(u),
  );
  return block && blockDayHit(today, blockWeekday) ? block : first;
}

export interface WeekSummary {
  id: string;
  title: string;
  total: number;
  done: number;
  understood: number;
  /** "4 of 6 done · 2 understood" */
  label: string;
}

/** One row per week: counts only, no percentage, no colour scale. */
export function weekSummaries(
  curriculum: Curriculum,
  states: Record<string, { status: UnitStatus } | undefined>,
): WeekSummary[] {
  return curriculum.weeks.map((w) => {
    const units = curriculum.units.filter((u) => u.week === w.id);
    const understood = units.filter((u) => states[u.id]?.status === "understood").length;
    const done = units.filter((u) => doneLike(states[u.id]?.status)).length;
    return {
      id: w.id,
      title: w.title,
      total: units.length,
      done,
      understood,
      label: `${done} of ${units.length} done · ${understood} understood`,
    };
  });
}

/** More than 3 sentences gets a hint, never a block. */
export const teachBackSentences = (text: string) =>
  text.split(/[.!?]+(?:\s+|$)/).filter((part) => part.trim() !== "").length;

/** Null when the replay self-count is two whole numbers with hits <= total. */
export function replayCountError(hits: number, total: number): string | null {
  if (!Number.isInteger(hits) || !Number.isInteger(total) || hits < 0 || total < 0)
    return "Use whole numbers, zero or more.";
  if (hits > total) return "Correct cannot be higher than total.";
  return null;
}

// ---------- WB-38 focus and WB-39 forward journal (private, settings JSON) ----------

export const CONCEPT_DAYS = 14;
export const GOALS_REVIEW_DAYS = 90;

export interface ActiveConcept {
  title: string;
  startedOn: string;
  days: number;
  note: string;
}
export interface LearningItem {
  id: string;
  kind: "book" | "series";
  title: string;
  doneParts: number;
  totalParts: number;
  takeaway: string;
}
export interface LearnFocus {
  activeConcept: ActiveConcept | null;
  items: LearningItem[];
}

export interface GoalThing {
  id: string;
  text: string;
  crossedOffAt: string | null;
}
export interface GoalRange {
  economic: string;
  things: GoalThing[];
  become: string;
}
export interface ForwardJournal {
  reasons: { personal: string; forOthers: string; honestSmall: string };
  enoughNumber: string;
  enoughPurpose: string;
  shortRange: GoalRange;
  longRange: GoalRange;
  lastReviewedOn: string | null;
}

export const emptyFocus = (): LearnFocus => ({ activeConcept: null, items: [] });
export const emptyForwardJournal = (): ForwardJournal => ({
  reasons: { personal: "", forOthers: "", honestSmall: "" },
  enoughNumber: "",
  enoughPurpose: "",
  shortRange: { economic: "", things: [], become: "" },
  longRange: { economic: "", things: [], become: "" },
  lastReviewedOn: null,
});

const daysSince = (from: string, today: string) =>
  (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/** One concept at a time: switching inside its days asks first. */
export const switchNeedsConfirm = (active: ActiveConcept | null, today: string): boolean =>
  active !== null && daysSince(active.startedOn, today) < active.days;

/** Read the goals again every 90 days; nothing to remind before the first read. */
export const reviewDue = (lastReviewedOn: string | null, today: string): boolean =>
  lastReviewedOn !== null && daysSince(lastReviewedOn, today) > GOALS_REVIEW_DAYS;
