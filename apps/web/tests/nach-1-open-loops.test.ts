import { describe, expect, it } from "vitest";
import { openLoopFacts } from "../src/lib/inline-review";

describe("WB-22 open loops today (B-183)", () => {
  it("counts today's losses and broken plans from the trades", () => {
    const facts = openLoopFacts(
      [
        { netPnl: -40, followedPlan: false },
        { netPnl: 25, followedPlan: true },
        { netPnl: -10, followedPlan: null },
      ],
      true,
    );
    expect(facts).toEqual({ losses: 2, mistakes: 1, prepared: true });
  });

  it("reports an unprepared day plan as an open uncertainty", () => {
    expect(openLoopFacts([], false)).toEqual({ losses: 0, mistakes: 0, prepared: false });
  });
});
