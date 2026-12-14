import { describe, expect, it } from "vitest";
import {
  DAILY_LIMIT,
  OFFSETS,
  addDays,
  blockDayHit,
  dueCards,
  newCard,
  rateCard,
  replayCountError,
  teachBackSentences,
  todaysUnit,
  unitUnderstood,
  weekSummaries,
  type CardState,
  type UnitState,
} from "../src/lib/learn";
import type { Curriculum, CurriculumUnit } from "../src/lib/curriculum";

describe("addDays", () => {
  it("crosses month and year ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-16", 60)).toBe("2027-01-15");
  });
});

describe("card schedule (worked example of the spec)", () => {
  it("uses the offsets +1/+3/+7/+21/+60 and a daily limit of 5", () => {
    expect(OFFSETS).toEqual([1, 3, 7, 21, 60]);
    expect(DAILY_LIMIT).toBe(5);
  });

  it("done on 2026-11-16: stage 0, due the 17th", () => {
    const c = newCard("w01-2-c1", "2026-11-16");
    expect(c).toMatchObject({
      status: "scheduled",
      anchorDate: "2026-11-16",
      stage: 0,
      dueDate: "2026-11-17",
      goodStreak: 0,
      lastReviewDate: null,
    });
  });

  it("knew it on the 17th: stage 1, due the 19th", () => {
    const c = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    expect(c).toMatchObject({ stage: 1, dueDate: "2026-11-19", lastAnswer: "knew" });
    expect(c.lastReviewDate).toBe("2026-11-17");
  });

  it("no on the 19th: stage 0, anchor the 19th, due the 20th", () => {
    const knew = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    const c = rateCard(knew, "no", "2026-11-19");
    expect(c).toMatchObject({
      stage: 0,
      anchorDate: "2026-11-19",
      dueDate: "2026-11-20",
      goodStreak: 0,
      lastAnswer: "no",
    });
  });

  it("partly keeps the stage, is due tomorrow and resets the streak", () => {
    const knew = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    expect(knew.goodStreak).toBe(1);
    const c = rateCard(knew, "partly", "2026-11-19");
    expect(c).toMatchObject({
      stage: 1,
      dueDate: "2026-11-20",
      goodStreak: 0,
      anchorDate: "2026-11-16",
    });
  });

  it("a card rated late is due the day after it, never in the past", () => {
    const c = rateCard(newCard("c", "2026-11-16"), "knew", "2026-12-20");
    expect(c.dueDate).toBe("2026-12-21");
  });

  it("two knew-it ratings at least 3 days apart make the card understood", () => {
    const first = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    expect(first.status).toBe("scheduled");
    const second = rateCard(first, "knew", "2026-11-20");
    expect(second.goodStreak).toBe(2);
    expect(second.status).toBe("understood");
    expect(second.dueDate).not.toBeNull(); // the schedule runs on up to +60
  });

  it("knew-it ratings less than 3 days apart do not raise the streak", () => {
    const first = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    const second = rateCard(first, "knew", "2026-11-19");
    expect(second.goodStreak).toBe(1);
    expect(second.status).toBe("scheduled");
    expect(second.stage).toBe(2);
  });

  it("walks the whole ladder and finishes after +60", () => {
    let c: CardState = newCard("c", "2026-01-01");
    const days: string[] = [];
    let today = c.dueDate!;
    for (let i = 0; i < 4; i++) {
      c = rateCard(c, "knew", today);
      days.push(c.dueDate!);
      today = c.dueDate!;
    }
    expect(days).toEqual(["2026-01-04", "2026-01-08", "2026-01-22", "2026-03-02"]);
    expect(c.stage).toBe(4);
    const last = rateCard(c, "knew", today);
    expect(last.dueDate).toBeNull();
    expect(last.status).toBe("understood");
    expect(last.stage).toBe(4);
  });

  it("falls back to scheduled when an understood card is rated no", () => {
    let c = rateCard(newCard("c", "2026-11-16"), "knew", "2026-11-17");
    c = rateCard(c, "knew", "2026-11-20");
    expect(c.status).toBe("understood");
    expect(rateCard(c, "no", "2026-11-25").status).toBe("scheduled");
  });
});

describe("dueCards", () => {
  const card = (id: string, dueDate: string | null, stage = 0): CardState => ({
    id,
    status: "scheduled",
    anchorDate: "2026-11-01",
    stage,
    dueDate,
    lastReviewDate: null,
    lastAnswer: null,
    goodStreak: 0,
  });

  it("returns exactly 5 of 8 due cards, ordered by due date, stage, id", () => {
    const cards = [
      card("h", "2026-11-10"),
      card("g", "2026-11-11"),
      card("f", "2026-11-12"),
      card("e", "2026-11-13", 2),
      card("d", "2026-11-13", 1),
      card("c", "2026-11-13", 1),
      card("b", "2026-11-14"),
      card("a", "2026-11-14"),
    ];
    const { shown, waiting } = dueCards(cards, "2026-11-16");
    expect(shown.map((c) => c.id)).toEqual(["h", "g", "f", "c", "d"]);
    expect(waiting).toBe(3);
  });

  it("skips future and finished cards", () => {
    const { shown, waiting } = dueCards(
      [card("a", "2026-11-17"), card("b", null), card("c", "2026-11-16")],
      "2026-11-16",
    );
    expect(shown.map((c) => c.id)).toEqual(["c"]);
    expect(waiting).toBe(0);
  });

  it("returns nothing when nothing is due", () => {
    expect(dueCards([], "2026-11-16")).toEqual({ shown: [], waiting: 0 });
  });
});

const unit = (
  id: string,
  kind: "micro" | "block",
  week = "w01",
  over: Partial<CurriculumUnit> = {},
) =>
  ({
    id,
    week,
    kind,
    day: kind === "micro" ? Number(id.split("-")[1]) : null,
    title: id,
    goal: "g",
    minutes: kind === "micro" ? 8 : 75,
    topics: ["L-T1"],
    coreIdea: { by: "SA", text: "t" },
    sources: ["s"],
    cards:
      kind === "micro"
        ? [1, 2].map((n) => ({ id: `${id}-c${n}`, q: "q", a: "a", source: "s" }))
        : [],
    exercises: [],
    prereq: [],
    playbookRef: null,
    v3: kind === "block" ? { total: 10, ratio: 0.8 } : null,
    mentorSections: [],
    ...over,
  }) as CurriculumUnit;

const curriculum: Curriculum = {
  version: 1,
  weeks: [
    { id: "w01", title: "One", topics: ["L-T1"] },
    { id: "w02", title: "Two", topics: ["L-T1"] },
  ],
  units: [
    ...["1", "2", "3", "4", "5"].map((n) => unit(`w01-${n}`, "micro")),
    unit("w01-b", "block"),
    unit("w02-1", "micro", "w02", { prereq: ["w01-b"] }),
    unit("w02-2", "micro", "w02"),
  ],
};
const open = (): Record<string, UnitState> => ({});
const s = (status: UnitState["status"], extra: Partial<UnitState> = {}): UnitState => ({
  status,
  teachBack: "",
  replayHits: null,
  replayTotal: null,
  ...extra,
});
const SATURDAY = 6;

describe("blockDayHit", () => {
  it("compares the weekday of a date with the setting (0 = Sunday)", () => {
    expect(blockDayHit("2026-11-21", 6)).toBe(true); // Saturday
    expect(blockDayHit("2026-11-22", 6)).toBe(false);
    expect(blockDayHit("2026-11-22", 0)).toBe(true);
  });
});

describe("todaysUnit", () => {
  it("is the first open micro unit", () => {
    expect(todaysUnit(curriculum, open(), "2026-11-16", SATURDAY)?.id).toBe("w01-1");
    expect(todaysUnit(curriculum, { "w01-1": s("done") }, "2026-11-17", SATURDAY)?.id).toBe(
      "w01-2",
    );
  });

  it("skipped and understood units are not offered again", () => {
    const states = { "w01-1": s("skipped"), "w01-2": s("understood") };
    expect(todaysUnit(curriculum, states, "2026-11-17", SATURDAY)?.id).toBe("w01-3");
  });

  it("is the week block once the five micro units are done", () => {
    const states = Object.fromEntries(
      ["1", "2", "3", "4", "5"].map((n) => [`w01-${n}`, s("done")]),
    );
    expect(todaysUnit(curriculum, states, "2026-11-18", SATURDAY)?.id).toBe("w01-b");
  });

  it("is the week block on the block weekday even with micro units left", () => {
    expect(todaysUnit(curriculum, { "w01-1": s("done") }, "2026-11-21", SATURDAY)?.id).toBe(
      "w01-b",
    );
  });

  it("does not jump to the next week's block on the block weekday", () => {
    const states = {
      ...Object.fromEntries(["1", "2", "3", "4", "5"].map((n) => [`w01-${n}`, s("done")])),
      "w01-b": s("done"),
    };
    expect(todaysUnit(curriculum, states, "2026-11-28", SATURDAY)?.id).toBe("w02-1");
  });

  it("skips a unit whose prereq is not done (a skipped prereq does not count)", () => {
    const gated: Curriculum = {
      ...curriculum,
      units: curriculum.units.map((u) => (u.id === "w01-2" ? { ...u, prereq: ["w01-1"] } : u)),
    };
    expect(todaysUnit(gated, { "w01-1": s("skipped") }, "2026-11-17", SATURDAY)?.id).toBe("w01-3");
    expect(todaysUnit(gated, { "w01-1": s("done") }, "2026-11-17", SATURDAY)?.id).toBe("w01-2");
  });

  it("is null when everything is done", () => {
    const states = Object.fromEntries(curriculum.units.map((u) => [u.id, s("done")]));
    expect(todaysUnit(curriculum, states, "2026-11-16", SATURDAY)).toBeNull();
  });
});

describe("unitUnderstood", () => {
  const understoodCard = (id: string): CardState => ({
    id,
    status: "understood",
    anchorDate: "2026-11-16",
    stage: 2,
    dueDate: "2026-11-30",
    lastReviewDate: "2026-11-20",
    lastAnswer: "knew",
    goodStreak: 2,
  });
  const scheduled = (id: string): CardState => ({
    ...understoodCard(id),
    status: "scheduled",
    goodStreak: 1,
  });

  it("micro unit: all own cards understood", () => {
    const u = curriculum.units[0]!;
    const cards = new Map([
      ["w01-1-c1", understoodCard("w01-1-c1")],
      ["w01-1-c2", understoodCard("w01-1-c2")],
    ]);
    expect(unitUnderstood(u, curriculum, cards, s("done"))).toBe(true);
    cards.set("w01-1-c2", scheduled("w01-1-c2"));
    expect(unitUnderstood(u, curriculum, cards, s("done"))).toBe(false);
    expect(unitUnderstood(u, curriculum, new Map(), s("done"))).toBe(false);
  });

  it("micro unit: a unit that is not done is never understood", () => {
    const u = curriculum.units[0]!;
    const cards = new Map([
      ["w01-1-c1", understoodCard("w01-1-c1")],
      ["w01-1-c2", understoodCard("w01-1-c2")],
    ]);
    expect(unitUnderstood(u, curriculum, cards, s("open"))).toBe(false);
    expect(unitUnderstood(u, curriculum, cards, s("skipped"))).toBe(false);
  });

  const allUnderstood = () =>
    new Map(
      curriculum.units
        .filter((u) => u.week === "w01" && u.kind === "micro")
        .flatMap((u) => u.cards.map((c) => [c.id, understoodCard(c.id)] as const)),
    );

  it("block: needs V1 (cards), V2 (teach-back) and V3 (replay count)", () => {
    const b = curriculum.units.find((u) => u.id === "w01-b")!;
    const good = s("done", { teachBack: "size = risk / stop", replayHits: 8, replayTotal: 10 });
    expect(unitUnderstood(b, curriculum, allUnderstood(), good)).toBe(true);
    expect(unitUnderstood(b, curriculum, new Map(), good)).toBe(false); // V1 missing
    expect(unitUnderstood(b, curriculum, allUnderstood(), { ...good, teachBack: " " })).toBe(false); // V2
    expect(unitUnderstood(b, curriculum, allUnderstood(), { ...good, replayHits: 7 })).toBe(false); // 70 %
    expect(
      unitUnderstood(b, curriculum, allUnderstood(), { ...good, replayTotal: 9, replayHits: 9 }),
    ).toBe(false); // < total 10
    expect(
      unitUnderstood(b, curriculum, allUnderstood(), {
        ...good,
        replayHits: null,
        replayTotal: null,
      }),
    ).toBe(false);
  });
});

describe("weekSummaries", () => {
  it("counts done and understood units per week without a percentage", () => {
    const rows = weekSummaries(curriculum, {
      "w01-1": s("done"),
      "w01-2": s("understood"),
      "w01-3": s("skipped"),
    });
    expect(rows[0]).toMatchObject({ id: "w01", title: "One", total: 6, done: 2, understood: 1 });
    expect(rows[0]!.label).toBe("2 of 6 done · 1 understood");
    expect(rows[1]).toMatchObject({ id: "w02", total: 2, done: 0, understood: 0 });
  });
});

describe("teach-back and replay count checks", () => {
  it("counts sentences", () => {
    expect(teachBackSentences("")).toBe(0);
    expect(teachBackSentences("One. Two! Three?")).toBe(3);
    expect(teachBackSentences("Size is risk / stop")).toBe(1);
    expect(teachBackSentences("1. 2. 3. 4.")).toBe(4);
  });

  it("validates the replay self-count", () => {
    expect(replayCountError(3, 3)).toBeNull();
    expect(replayCountError(4, 3)).toMatch(/total/);
    expect(replayCountError(-1, 3)).not.toBeNull();
    expect(replayCountError(1.5, 3)).not.toBeNull();
  });
});
