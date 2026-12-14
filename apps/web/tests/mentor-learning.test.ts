import { describe, expect, it } from "vitest";
import {
  SIGNAL_UNITS,
  learningLine,
  mentionedUnitTitles,
  refresherLines,
  type LearnSnapshot,
} from "../src/lib/mentor-learning";
import { SIGNAL_TEXT } from "../src/lib/mentor-signals";
import type { Curriculum, CurriculumUnit } from "../src/lib/curriculum";

const unit = (id: string, title: string): CurriculumUnit =>
  ({
    id,
    title,
    week: id.slice(0, 3),
    kind: id.endsWith("b") ? "block" : "micro",
  }) as CurriculumUnit;
const curriculum = {
  version: 1,
  weeks: [],
  units: [
    unit("w01-1", "Risk per trade"),
    unit("w01-b", "Risk and rules"),
    unit("w02-1", "One-sentence reason"),
    unit("w02-b", "Plan block"),
  ],
} as unknown as Curriculum;

const snap = (over: Partial<LearnSnapshot> = {}): LearnSnapshot => ({
  completed: [],
  currentId: null,
  due: 0,
  ...over,
});

describe("learningLine", () => {
  it("reads like the spec example", () => {
    const line = learningLine(
      curriculum,
      snap({
        completed: [
          { id: "w01-b", status: "done", doneAt: "2026-11-21" },
          { id: "w01-1", status: "understood", doneAt: "2026-11-16" },
        ],
        currentId: "w02-1",
        due: 3,
      }),
    );
    expect(line).toBe(
      "[Learning] completed: w01-b Risk and rules, w01-1 Risk per trade (understood); current: w02-1 One-sentence reason; due: 3 cards",
    );
  });

  it("says completed: none and current: none without rows", () => {
    expect(learningLine(curriculum, snap())).toBe(
      "[Learning] completed: none; current: none; due: 0 cards",
    );
  });

  it("uses the singular for one card", () => {
    expect(learningLine(curriculum, snap({ due: 1 }))).toContain("due: 1 card");
    expect(learningLine(curriculum, snap({ due: 1 }))).not.toContain("1 cards");
  });

  it("lists at most the 8 newest and counts the rest", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({
      id: "w01-1",
      status: "done" as const,
      doneAt: `2026-11-${String(10 + i).padStart(2, "0")}`,
    }));
    const big = {
      ...curriculum,
      units: Array.from({ length: 11 }, (_, i) =>
        unit(`w${String(i + 1).padStart(2, "0")}-1`, `T${i + 1}`),
      ),
    } as Curriculum;
    const line = learningLine(
      big,
      snap({
        completed: many.map((m, i) => ({ ...m, id: `w${String(i + 1).padStart(2, "0")}-1` })),
      }),
    );
    expect(line).toContain("T11");
    expect(line).toContain("T4");
    expect(line).not.toContain("T3,");
    expect(line).toContain("+3 more");
  });

  it("ignores completed ids that are not in the file", () => {
    expect(
      learningLine(
        curriculum,
        snap({ completed: [{ id: "w99-1", status: "done", doneAt: "2026-11-01" }] }),
      ),
    ).toContain("completed: none");
  });
});

describe("refresherLines", () => {
  const done = (id: string) => ({ id, status: "done" as const, doneAt: "2026-11-16" });

  it("adds a line only for a completed unit, the first completed one of the signal", () => {
    expect(refresherLines(["no-plan"], curriculum, snap({ completed: [done("w02-1")] }))).toEqual([
      "[Refresher] no-plan: w02-1 One-sentence reason",
    ]);
    expect(refresherLines(["no-plan"], curriculum, snap({ completed: [done("w02-b")] }))).toEqual([
      "[Refresher] no-plan: w02-b Plan block",
    ]);
  });

  it("adds nothing when the unit is not completed or the signal has no unit", () => {
    expect(refresherLines(["no-plan"], curriculum, snap())).toEqual([]);
    expect(
      refresherLines(["unknown-signal"], curriculum, snap({ completed: [done("w02-1")] })),
    ).toEqual([]);
  });

  it("maps only signals the journal can detect", () => {
    for (const signal of Object.keys(SIGNAL_UNITS))
      expect(SIGNAL_TEXT[signal], signal).toBeDefined();
    expect(SIGNAL_UNITS["no-plan"]).toEqual(["w02-1", "w02-b"]);
    expect(SIGNAL_UNITS["plan-broken-win"]).toEqual(["w11-2"]);
  });
});

describe("mentionedUnitTitles", () => {
  it("finds unit titles of units that are not completed", () => {
    const completed = snap({ completed: [{ id: "w01-1", status: "done", doneAt: "2026-11-16" }] });
    expect(
      mentionedUnitTitles("Revisit Risk per trade and One-sentence reason.", curriculum, completed),
    ).toEqual(["One-sentence reason"]);
    expect(mentionedUnitTitles("Revisit Risk per trade.", curriculum, completed)).toEqual([]);
    expect(mentionedUnitTitles("Nothing here", curriculum, snap())).toEqual([]);
  });
});
