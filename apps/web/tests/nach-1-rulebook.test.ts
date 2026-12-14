import { describe, expect, it } from "vitest";
import { THRESHOLD_STREAK, brokeAfterLosses, followedStreak, stepUp } from "../src/lib/rulebook";

describe("WB-43 psychological threshold, part a", () => {
  it("needs 30 trades in a row with followed_plan = true before a step up", () => {
    expect(THRESHOLD_STREAK).toBe(30);
    const twentyNine = Array.from({ length: 29 }, () => true);
    expect(followedStreak(twentyNine)).toBe(29);
    expect(followedStreak([...twentyNine, true])).toBe(30);
  });

  it("a plan break resets the streak, unjudged trades are skipped", () => {
    expect(followedStreak([true, true, false, true])).toBe(1);
    expect(followedStreak([true, null, true])).toBe(2);
    expect(followedStreak([])).toBe(0);
  });

  it("steps up by about x1.5 of the current cap, two decimals", () => {
    expect(stepUp(1)).toBe(1.5);
    expect(stepUp(0.5)).toBe(0.75);
    expect(stepUp(0.8)).toBe(1.2);
  });

  it("counts broken plans on the trade after the last three losses", () => {
    // oldest first; losses at index 0, 2, 4; trade after each: 1 (followed), 3 (broke), 5 (broke)
    const trades = [
      { netPnl: -10, followedPlan: true },
      { netPnl: 20, followedPlan: true },
      { netPnl: -10, followedPlan: true },
      { netPnl: 5, followedPlan: false },
      { netPnl: -10, followedPlan: true },
      { netPnl: 5, followedPlan: false },
    ];
    expect(brokeAfterLosses(trades)).toEqual({ broke: 2, of: 3 });
  });

  it("reports zero of zero without losses", () => {
    expect(brokeAfterLosses([{ netPnl: 10, followedPlan: true }])).toEqual({ broke: 0, of: 0 });
  });
});
