/**
 * Fact lines about the learning programme for the mentor (LERNEN-C). Pure: the caller reads
 * learn_progress and curriculum.json and passes them in. The code decides what counts as completed;
 * the mentor only words it. Nothing here touches the mentor's prompt or its hardening.
 */
import type { Curriculum } from "./curriculum";

export interface LearnSnapshot {
  /** Units with status done or understood */
  completed: { id: string; status: "done" | "understood"; doneAt: string }[];
  /** Today's unit id, or null */
  currentId: string | null;
  /** Cards due today (all of them, not only the 5 shown) */
  due: number;
}

export const LEARNING_LIST_MAX = 8;

/** Signal (lib/mentor-signals.ts) to unit ids; the first completed one is the refresher. */
export const SIGNAL_UNITS: Record<string, string[]> = {
  "no-plan": ["w02-1", "w02-b"],
  "plan-broken-win": ["w11-2"],
  "plan-followed-loss": ["w11-2"],
  "be-exit": ["w07-2", "w07-b"],
  "gave-back": ["w07-2", "w07-3"],
  "early-exit": ["w07-3", "w07-5"],
  "stop-moved": ["w01-3", "w07-5"],
  "big-loss": ["w01-1", "w01-2"],
  "size-over-plan": ["w01-2"],
  "entry-worse": ["w06-4"],
  // Trading window: 14:30–17:00 CET (New York session); the signal text lives in mentor-signals.ts.
  "outside-window": ["w10-1"],
  "quick-reentry": ["w08-4"],
  "over-max-trades": ["w10-2", "w08-3"],
  "repeat-mistake": ["w11-4"],
  "loss-streak": ["w08-3"],
};

const titles = (curriculum: Curriculum) => new Map(curriculum.units.map((u) => [u.id, u.title]));

/** `[Learning] completed: …; current: …; due: N cards` */
export function learningLine(curriculum: Curriculum, snapshot: LearnSnapshot): string {
  const name = titles(curriculum);
  const order = new Map(curriculum.units.map((u, i) => [u.id, i]));
  const completed = snapshot.completed
    .filter((c) => name.has(c.id))
    .sort((a, b) => b.doneAt.localeCompare(a.doneAt) || order.get(b.id)! - order.get(a.id)!);
  const shown = completed
    .slice(0, LEARNING_LIST_MAX)
    .map((c) => `${c.id} ${name.get(c.id)}${c.status === "understood" ? " (understood)" : ""}`);
  const rest = completed.length - shown.length;
  const done = shown.length ? shown.join(", ") + (rest > 0 ? `, +${rest} more` : "") : "none";
  const current =
    snapshot.currentId && name.has(snapshot.currentId)
      ? `${snapshot.currentId} ${name.get(snapshot.currentId)}`
      : "none";
  return `[Learning] completed: ${done}; current: ${current}; due: ${snapshot.due} ${snapshot.due === 1 ? "card" : "cards"}`;
}

/** `[Refresher] <signal>: <id title>`, only when the mapped unit is completed. */
export function refresherLines(
  signals: string[],
  curriculum: Curriculum,
  snapshot: LearnSnapshot,
): string[] {
  const name = titles(curriculum);
  const completed = new Set(snapshot.completed.map((c) => c.id));
  const lines: string[] = [];
  for (const signal of signals) {
    const id = (SIGNAL_UNITS[signal] ?? []).find((u) => completed.has(u) && name.has(u));
    if (id) lines.push(`[Refresher] ${signal}: ${id} ${name.get(id)}`);
  }
  return lines;
}

/** Titles of units in an answer that are not completed: the mentor-check treats them as a problem. */
export function mentionedUnitTitles(
  answer: string,
  curriculum: Curriculum,
  snapshot: LearnSnapshot,
): string[] {
  const completed = new Set(snapshot.completed.map((c) => c.id));
  const text = answer.toLowerCase();
  return curriculum.units
    .filter((u) => !completed.has(u.id) && text.includes(u.title.toLowerCase()))
    .map((u) => u.title);
}
