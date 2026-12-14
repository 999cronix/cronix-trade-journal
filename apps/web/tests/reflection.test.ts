import { describe, expect, it } from "vitest";
import {
  LEAKS,
  REFLECTION_POOL,
  buildFacts,
  factFlag,
  isoWeekKey,
  pickQuestions,
  tightenRules,
  topLeak,
  weekBounds,
} from "../src/lib/reflection";

describe("week keys", () => {
  it("names the ISO week and its Monday to Sunday", () => {
    expect(isoWeekKey("2026-11-26")).toBe("2026-W48");
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53");
    expect(weekBounds("2026-W48")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(weekBounds("nonsense")).toBeNull();
  });
});

describe("pickQuestions (WB-26)", () => {
  it("shows 3 of the 12 questions, a different 3 each week", () => {
    expect(REFLECTION_POOL).toHaveLength(12);
    const seen = new Set<string>();
    for (let w = 1; w <= 4; w++) {
      const keys = pickQuestions(`2026-W${String(w).padStart(2, "0")}`);
      expect(keys).toHaveLength(3);
      expect(new Set(keys).size).toBe(3);
      keys.forEach((k) => seen.add(k));
    }
    expect(seen.size).toBe(12);
    // index = (week x 3 + k) mod 12: week 48 -> 144 mod 12 = 0
    expect(pickQuestions("2026-W48")).toEqual(["icarus_wait", "icarus_review", "icarus_seen"]);
    expect(pickQuestions("2026-W47")).toEqual(["plant_disc", "plant_plan", "plant_patient"]);
  });
  it("puts the next unanswered icarus question first in a plus week", () => {
    const keys = pickQuestions("2026-W47", { plusWeek: true, answeredIcarus: ["icarus_wait"] });
    expect(keys).toEqual(["icarus_review", "plant_disc", "plant_plan"]);
    expect(pickQuestions("2026-W47", { plusWeek: false, answeredIcarus: [] })[0]).toBe(
      "plant_disc",
    );
  });
  it("keeps the rotation when every icarus question was answered", () => {
    const all = REFLECTION_POOL.filter((q) => q.key.startsWith("icarus_")).map((q) => q.key);
    expect(pickQuestions("2026-W47", { plusWeek: true, answeredIcarus: all })[0]).toBe(
      "plant_disc",
    );
  });
});

describe("tightenRules", () => {
  it("needs two Yes on icarus questions", () => {
    expect(tightenRules({ icarus_wait: "yes", icarus_size: "yes" })).toBe(true);
    expect(tightenRules({ icarus_wait: "yes", plant_disc: "yes" })).toBe(false);
    expect(tightenRules({ icarus_wait: "yes", icarus_size: "no" })).toBe(false);
  });
});

describe("factFlag", () => {
  it("marks a clean claim when the fact deviates by more than 20 percent", () => {
    // "I follow my plan" yes, but 2 of 9 trades moved the stop (22 %)
    expect(factFlag("plant_plan", "yes", 2 / 9)).toBe(true);
    expect(factFlag("plant_plan", "yes", 0.2)).toBe(false);
    // negative statement: "I traded to be seen" no, fact 30 % bad
    expect(factFlag("icarus_review", "no", 0.3)).toBe(true);
    expect(factFlag("icarus_review", "yes", 0.9)).toBe(false);
    expect(factFlag("plant_plan", "unsure", 0.9)).toBe(false);
    expect(factFlag("plant_plan", "yes", null)).toBe(false);
  });
});

describe("topLeak (B-127)", () => {
  it("is the most repeated mistake tag of the week", () => {
    expect(topLeak([["Revenge"], ["Revenge", "Chased"], ["Chased"], ["Revenge"]])).toEqual({
      tag: "Revenge",
      count: 3,
    });
    expect(topLeak([[], []])).toBeNull();
  });
});

describe("leak chips (WB-43 b)", () => {
  it("has the six named leaks and the Avenger links to the size rule", () => {
    expect(LEAKS.map((l) => l.name)).toEqual([
      "The Hedger",
      "The Giver-Back",
      "The Frozen Deer",
      "The Avenger",
      "The Pocket Gambler",
      "The Hunted",
    ]);
    expect(LEAKS.find((l) => l.key === "avenger")?.link).toBe("/rules#WB-05");
    expect(LEAKS.filter((l) => l.link)).toHaveLength(1);
  });
});

describe("buildFacts", () => {
  const base = {
    trades: 9,
    tradingDays: 5,
    reviewedDays: 3,
    journalDays: 4,
    forced: 2,
    typed: 8,
    riskAvg: 150,
    riskMedianBefore: 100,
    missedPlans: 2,
    lossTrades: 4,
    lossWithoutNote: 3,
    tagCounts: { "Moved stop": 2, "Needed approval": 1, "Entered early": 1 } as Record<
      string,
      number
    >,
  };
  it("counts the facts the journal can prove", () => {
    const f = buildFacts(base);
    expect(f.plant_plan).toMatchObject({ text: "2 of 9 trades with stop moved", badShare: 2 / 9 });
    expect(f.icarus_review).toMatchObject({ badShare: 2 / 5 });
    expect(f.icarus_review!.text).toContain("2 of 5 trading days");
    expect(f.icarus_size!.text).toContain("150");
    expect(f.icarus_size!.badShare).toBeCloseTo(0.5);
    expect(f.att_confirm).toMatchObject({ text: "2 missed plans", badShare: null });
    expect(f.att_excuses).toMatchObject({ badShare: 3 / 4 });
    expect(f.att_opinions!.text).toBe("1 trade marked Needed approval");
    expect(f.plant_disc).toMatchObject({ badShare: 1 / 5 });
    expect(f.plant_patient!.text).toBe("1 of 9 trades entered early");
    expect(f.icarus_wait).toMatchObject({ badShare: 2 / 8 });
  });
  it("says so instead of inventing a fact when the data is missing", () => {
    const f = buildFacts({
      ...base,
      trades: 0,
      tradingDays: 0,
      typed: 0,
      lossTrades: 0,
      riskAvg: null,
    });
    expect(f.plant_plan).toMatchObject({ badShare: null });
    expect(f.icarus_wait!.text).toBe("no entry typed this week");
    expect(f.icarus_seen).toEqual({ text: "", badShare: null });
  });
});
