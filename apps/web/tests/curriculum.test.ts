import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateCurriculum, type Curriculum } from "../src/lib/curriculum";

const file = join(__dirname, "..", "knowledge", "curriculum.json");
const raw = (): unknown => JSON.parse(readFileSync(file, "utf8"));
const clone = (): Curriculum => structuredClone(raw()) as Curriculum;

const errorsOf = (c: unknown, options?: { complete?: boolean }) => {
  const r = validateCurriculum(c, options);
  return r.ok ? [] : r.errors;
};

describe("curriculum.json (full programme)", () => {
  it("passes the validator in complete mode", () => {
    expect(errorsOf(raw(), { complete: true })).toEqual([]);
  });

  it("holds 12 weeks with five micro units and one block each, two to three cards per micro unit", () => {
    const r = validateCurriculum(raw(), { complete: true });
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const { weeks, units } = r.curriculum;
    expect(weeks).toHaveLength(12);
    expect(units).toHaveLength(72);
    for (const w of weeks) {
      expect(units.filter((u) => u.week === w.id).map((u) => u.id)).toEqual(
        [1, 2, 3, 4, 5, "b"].map((d) => `${w.id}-${d}`),
      );
    }
    for (const u of units.filter((u) => u.kind === "micro")) {
      expect(u.cards.length, u.id).toBeGreaterThanOrEqual(2);
      expect(u.cards.length, u.id).toBeLessThanOrEqual(3);
    }
    for (const u of units.filter((u) => u.kind === "block")) expect(u.cards, u.id).toEqual([]);
  });

  it("only points to mentor sections that exist in mentor.md", () => {
    const md = readFileSync(join(__dirname, "..", "knowledge", "mentor.md"), "utf8");
    const ids = new Set([...md.matchAll(/^## ([\w-]+) \|/gm)].map((m) => m[1]));
    const r = validateCurriculum(raw(), { complete: true });
    if (!r.ok) throw new Error(r.errors.join("\n"));
    for (const u of r.curriculum.units)
      for (const s of u.mentorSections) expect(ids.has(s), `${u.id}: ${s}`).toBe(true);
  });

  it("holds at least 120 retrieval cards and only K1 to K11 playbook references", () => {
    const r = validateCurriculum(raw(), { complete: true });
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.curriculum.units.flatMap((u) => u.cards).length).toBeGreaterThanOrEqual(120);
    for (const u of r.curriculum.units)
      if (u.playbookRef !== null) expect(u.playbookRef, u.id).toMatch(/^K([1-9]|1[01])$/);
  });
});

describe("validateCurriculum rejects", () => {
  const mutations: [string, (c: Curriculum) => void, RegExp][] = [
    ["a non-object", () => undefined, /./],
    [
      "a duplicate unit id",
      (c) => {
        c.units[1]!.id = c.units[0]!.id;
      },
      /duplicate unit id/,
    ],
    [
      "a unit id that does not match its week",
      (c) => {
        c.units[0]!.week = "w02";
      },
      /week/,
    ],
    [
      "a micro unit with only one card",
      (c) => {
        c.units[0]!.cards.splice(1);
      },
      /2 to 3 cards/,
    ],
    [
      "a micro unit with four cards",
      (c) => {
        const u = c.units[0]!;
        u.cards.push({ ...u.cards[0]!, id: "w01-1-c3" }, { ...u.cards[0]!, id: "w01-1-c4" });
      },
      /2 to 3 cards/,
    ],
    [
      "a block with cards",
      (c) => {
        const b = c.units.find((u) => u.kind === "block")!;
        b.cards.push({ id: "w01-b-c1", q: "q", a: "a", source: "s" });
      },
      /block.*no cards|no cards/,
    ],
    [
      "a duplicate card id",
      (c) => {
        c.units[0]!.cards[1]!.id = c.units[0]!.cards[0]!.id;
      },
      /duplicate card id/,
    ],
    [
      "a card id that does not start with its unit id",
      (c) => {
        c.units[0]!.cards[0]!.id = "x-c1";
      },
      /card id/,
    ],
    [
      "an empty card question",
      (c) => {
        c.units[0]!.cards[0]!.q = " ";
      },
      /card.*q/,
    ],
    [
      "a card without a source",
      (c) => {
        c.units[0]!.cards[0]!.source = "";
      },
      /card.*source/,
    ],
    [
      "a prereq that does not exist",
      (c) => {
        c.units[0]!.prereq = ["w09-9"];
      },
      /prereq/,
    ],
    [
      "a prereq that comes later in the file",
      (c) => {
        c.units[0]!.prereq = ["w01-2"];
      },
      /prereq.*earlier/,
    ],
    [
      "a replay symbol outside US100, US500 and XAUUSD",
      (c) => {
        c.units.find((u) => u.kind === "block")!.exercises[1]!.symbols = ["BTCUSDT"];
      },
      /symbol/,
    ],
    [
      "a replay exercise without a symbol",
      (c) => {
        c.units.find((u) => u.kind === "block")!.exercises[1]!.symbols = [];
      },
      /replay.*symbol/,
    ],
    [
      "an unknown exercise type",
      (c) => {
        (c.units.find((u) => u.kind === "block")!.exercises[0] as { type: string }).type = "quiz";
      },
      /exercise type/,
    ],
    [
      "a block without a teach-back exercise",
      (c) => {
        const b = c.units.find((u) => u.kind === "block")!;
        b.exercises = b.exercises.filter((e) => e.type !== "teachback");
      },
      /teachback/,
    ],
    [
      "a block without v3",
      (c) => {
        c.units.find((u) => u.kind === "block")!.v3 = null;
      },
      /v3/,
    ],
    [
      "a v3 ratio above 1",
      (c) => {
        c.units.find((u) => u.kind === "block")!.v3 = { total: 10, ratio: 1.5 };
      },
      /v3/,
    ],
    [
      "a micro unit with v3",
      (c) => {
        c.units[0]!.v3 = { total: 10, ratio: 0.8 };
      },
      /v3/,
    ],
    [
      "a micro unit longer than 10 minutes",
      (c) => {
        c.units[0]!.minutes = 30;
      },
      /minutes/,
    ],
    [
      "a block outside 60 to 90 minutes",
      (c) => {
        c.units.find((u) => u.kind === "block")!.minutes = 20;
      },
      /minutes/,
    ],
    [
      "a micro day outside 1 to 5",
      (c) => {
        c.units[0]!.day = 6 as 1;
      },
      /day/,
    ],
    [
      "a block with a day",
      (c) => {
        c.units.find((u) => u.kind === "block")!.day = 3;
      },
      /day/,
    ],
    [
      "a coreIdea without SA or PA",
      (c) => {
        (c.units[0]!.coreIdea as { by: string }).by = "XX";
      },
      /coreIdea/,
    ],
    [
      "a unit without sources",
      (c) => {
        c.units[0]!.sources = [];
      },
      /sources/,
    ],
    [
      "a topic that is not L-T1 to L-T128",
      (c) => {
        c.units[0]!.topics = ["L-T999"];
      },
      /topic/,
    ],
    [
      "a playbookRef outside K1 to K11",
      (c) => {
        c.units[0]!.playbookRef = "K12";
      },
      /playbookRef/,
    ],
    [
      "a week topic that is invalid",
      (c) => {
        c.weeks[0]!.topics = ["T41"];
      },
      /topic/,
    ],
    [
      "a unit whose week is missing",
      (c) => {
        c.weeks = [];
      },
      /week/,
    ],
  ];
  for (const [name, mutate, pattern] of mutations)
    it(name, () => {
      const c = clone();
      if (name === "a non-object") {
        expect(errorsOf(null).length).toBeGreaterThan(0);
        return;
      }
      mutate(c);
      const errors = errorsOf(c);
      expect(errors.length, name).toBeGreaterThan(0);
      expect(errors.join("\n")).toMatch(pattern);
    });
});

describe("validateCurriculum complete mode", () => {
  const complete = (): Curriculum => {
    const base = clone();
    base.units = base.units.filter((u) => u.week === "w01");
    const weeks = [];
    const units = [];
    for (let w = 1; w <= 12; w++) {
      const wid = `w${String(w).padStart(2, "0")}`;
      weeks.push({ ...base.weeks[0]!, id: wid });
      for (const u of base.units) {
        const suffix = u.id.split("-")[1]!;
        const id = `${wid}-${suffix}`;
        units.push({
          ...structuredClone(u),
          id,
          week: wid,
          cards: u.cards.map((c) => ({ ...c, id: c.id.replace(u.id, id) })),
        });
      }
    }
    return { ...base, weeks, units };
  };

  it("accepts 12 weeks with 6 units each", () => {
    const errors = errorsOf(complete(), { complete: true });
    expect(errors.filter((e) => /12 weeks|72 units/.test(e))).toEqual([]);
  });

  it("flags a week without its block", () => {
    const c = complete();
    c.units = c.units.filter((u) => u.id !== "w05-b");
    expect(errorsOf(c, { complete: true }).join("\n")).toMatch(/w05.*block|72 units/);
  });

  it("flags weeks that are not ascending", () => {
    const c = complete();
    [c.weeks[0], c.weeks[1]] = [c.weeks[1]!, c.weeks[0]!];
    expect(errorsOf(c).join("\n")).toMatch(/weeks.*ascending/);
  });

  it("flags units of a later week placed before an earlier week", () => {
    const c = complete();
    const first = c.units.splice(0, 6);
    c.units.splice(6, 0, ...first); // week 1 now after week 2
    expect(errorsOf(c).join("\n")).toMatch(/units.*order/);
  });
});

describe("validateCurriculum unit order and hostile ids", () => {
  it("flags a micro unit that comes before an earlier day of its week", () => {
    const c = clone();
    [c.units[0], c.units[1]] = [c.units[1]!, c.units[0]!];
    expect(errorsOf(c).join("\n")).toMatch(/units.*order/);
  });

  it("flags a block that comes before the micro units of its week", () => {
    const c = clone();
    c.units.unshift(c.units.pop()!);
    expect(errorsOf(c).join("\n")).toMatch(/units.*order/);
  });

  it.each(["w01-(", "w01-[", "(.*", "w01-1-c1)"])(
    "reports a broken unit id %s instead of throwing",
    (id) => {
      const c = clone();
      c.units[0]!.id = id;
      let errors: string[] = [];
      expect(() => {
        errors = errorsOf(c);
      }).not.toThrow();
      expect(errors.length).toBeGreaterThan(0);
    },
  );
});
