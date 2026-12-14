import { describe, expect, it } from "vitest";
import {
  LEAK_R,
  QUADRANT_TEXT,
  computePlanVsActualLeak,
  dayPlanFollowedDefault,
  effectiveDailyLoss,
  executeLocked,
  isPrepared,
  mistakesFor,
  quadrantOf,
  riskForDay,
  summarizeDayReview,
  waitedShare,
} from "../src/lib/inline-review";
import { processFacts } from "../src/lib/weekly-facts";

describe("quadrantOf", () => {
  it("separates process from result", () => {
    expect(quadrantOf(true, "win")).toBe("followed_won");
    expect(quadrantOf(true, "loss")).toBe("followed_lost");
    expect(quadrantOf(false, "loss")).toBe("broke_lost");
    expect(quadrantOf(false, "win")).toBe("broke_won");
  });
  it("does not judge what is not judged or has no win/loss", () => {
    expect(quadrantOf(null, "win")).toBeNull();
    expect(quadrantOf(true, "breakeven")).toBeNull();
    expect(quadrantOf(false, "open")).toBeNull();
  });
  it("words the two verdicts of article 031 and flags the dangerous one", () => {
    expect(QUADRANT_TEXT.followed_lost.sentence).toBe(
      "Followed the plan · Lost — Also a good trade. Nothing to fix.",
    );
    expect(QUADRANT_TEXT.broke_won.sentence).toContain("BROKE THE PLAN · WON");
    expect(QUADRANT_TEXT.broke_won.sentence).toContain("The most dangerous trade there is.");
    expect(QUADRANT_TEXT.broke_won.tone).toBe("warn");
    expect(QUADRANT_TEXT.followed_won.tone).not.toBe("warn");
  });
});

describe("mistake tag protection (B-125)", () => {
  it("clears the tags when the plan was followed, even for a loss", () => {
    expect(mistakesFor(true, ["Chased"])).toEqual([]);
  });
  it("keeps the tags otherwise", () => {
    expect(mistakesFor(false, ["Chased"])).toEqual(["Chased"]);
    expect(mistakesFor(null, ["Needed approval"])).toEqual(["Needed approval"]);
  });
});

describe("computePlanVsActualLeak (B-123)", () => {
  const plan = { direction: "long" as const, entry: 100, stop: 90, size: 2 };
  it("finds nothing within 0.15R", () => {
    const r = computePlanVsActualLeak(plan, { avgEntry: 100.5, stopLoss: 90, quantity: 2 });
    expect(r.leaks).toEqual([]);
    expect(r.hasLeak).toBe(false);
  });
  it("flags a wider stop, an early entry and a bigger size", () => {
    const r = computePlanVsActualLeak(plan, { avgEntry: 98, stopLoss: 85, quantity: 3 });
    expect(r.leaks.map((l) => l.kind)).toEqual(["entry", "stop", "size"]);
    expect(r.leaks[1]!.message).toContain("wider");
    expect(r.leaks[0]!.r).toBeCloseTo(0.2);
    expect(LEAK_R).toBe(0.15);
  });
  it("calls a tighter stop tighter, and reads shorts the other way round", () => {
    const short = { direction: "short" as const, entry: 100, stop: 110, size: 1 };
    const tighter = computePlanVsActualLeak(short, { avgEntry: 100, stopLoss: 105, quantity: 1 });
    expect(tighter.leaks[0]!.message).toContain("tighter");
    const wider = computePlanVsActualLeak(short, { avgEntry: 100, stopLoss: 115, quantity: 1 });
    expect(wider.leaks[0]!.message).toContain("wider");
  });
  it("skips what the plan or trade does not state", () => {
    expect(
      computePlanVsActualLeak(
        { direction: "long", entry: null, stop: null, size: 1 },
        { avgEntry: 100, stopLoss: null, quantity: 1 },
      ).leaks,
    ).toEqual([]);
  });
});

describe("summarizeDayReview", () => {
  it("counts Bad Process / Win apart from disciplined wins", () => {
    const s = summarizeDayReview([
      { followedPlan: true, status: "win", score: 4, entryType: "waited", reviewed: true },
      { followedPlan: false, status: "win", score: 1, entryType: "forced", reviewed: true },
      { followedPlan: false, status: "loss", score: 2, entryType: null, reviewed: false },
      { followedPlan: true, status: "loss", score: null, entryType: null, reviewed: false },
    ]);
    expect(s.counts).toEqual({
      followed_won: 1,
      followed_lost: 1,
      broke_lost: 1,
      broke_won: 1,
    });
    expect(s.badProcessWins).toBe(1);
    expect(s.adherenceAvg).toBeCloseTo((4 + 1 + 2) / 3);
    expect(s.reviewed).toBe(2);
    expect(s.total).toBe(4);
  });
  it("has no average without scores", () => {
    expect(summarizeDayReview([]).adherenceAvg).toBeNull();
  });
});

describe("waitedShare (WB-23)", () => {
  it("shows tracking below 10 trades", () => {
    expect(waitedShare(["waited", "waited", "forced"], 70).status).toBe("tracking");
  });
  it("warns below the target from 10 trades on, ignores unsure", () => {
    const types = [
      ...Array<"waited">(6).fill("waited"),
      ...Array<"forced">(4).fill("forced"),
      "unsure" as const,
    ];
    const s = waitedShare(types, 70);
    expect(s).toMatchObject({ waited: 6, forced: 4, status: "below" });
    expect(s.pct).toBeCloseTo(60);
  });
  it("is fine at or above the target", () => {
    const types = [...Array<"waited">(7).fill("waited"), ...Array<"forced">(3).fill("forced")];
    expect(waitedShare(types, 70).status).toBe("ok");
  });
  it("gives 62.5 % for 5 waited and 3 forced", () => {
    const s = waitedShare(
      [...Array<"waited">(5).fill("waited"), ...Array<"forced">(3).fill("forced")],
      70,
    );
    expect(s.pct).toBeCloseTo(62.5);
  });
});

describe("day state and context (WB-20)", () => {
  const rb = { maxRiskPct: 1, learning: false, learningRiskPct: 0.5, reducedRiskPct: 0.5 };
  it("clear means the standard risk, learning mode its own", () => {
    expect(riskForDay(rb, "green", "clear")).toMatchObject({ kind: "standard", pct: 1 });
    expect(riskForDay({ ...rb, learning: true }, "green", "clear").pct).toBe(0.5);
  });
  it("mixed means the reduced risk, unclear means flat", () => {
    expect(riskForDay(rb, "yellow", "mixed")).toMatchObject({ kind: "reduced", pct: 0.5 });
    expect(riskForDay(rb, "green", "unclear")).toMatchObject({ kind: "flat", pct: null });
  });
  it("hints on the state without blocking", () => {
    expect(riskForDay(rb, "yellow", "clear").hint).toBe("Reduce size");
    expect(riskForDay(rb, "red", "clear").hint).toBe(
      "Your own rule: unsure or unfit means do not trade",
    );
    expect(riskForDay(rb, "red", "clear").kind).toBe("standard");
    expect(riskForDay(rb, "green", "clear").hint).toBe("");
  });
  it("locks Execute only today and only without both values", () => {
    const both = { stateBefore: "green", clarity: "clear" };
    expect(executeLocked(null, true)).toBe(true);
    expect(executeLocked({ stateBefore: "green", clarity: "" }, true)).toBe(true);
    expect(executeLocked(both, true)).toBe(false);
    expect(executeLocked(null, false)).toBe(false);
  });
});

describe("day plan fields (WB-21, WB-22)", () => {
  it("is prepared with bias, levels and scenarios", () => {
    expect(isPrepared({ bias: "up", levels: "PDH", scenarios: "if x then y" })).toBe(true);
    expect(isPrepared({ bias: "up", levels: " ", scenarios: "if x then y" })).toBe(false);
  });
  it("lets the day's max risk replace the daily loss", () => {
    expect(effectiveDailyLoss(300, 150)).toBe(150);
    expect(effectiveDailyLoss(300, null)).toBe(300);
    expect(effectiveDailyLoss(null, 150)).toBe(150);
    expect(effectiveDailyLoss(300, 0)).toBe(300);
  });
  it("prefills Plan followed from the day's trades", () => {
    expect(dayPlanFollowedDefault([])).toBeNull();
    expect(dayPlanFollowedDefault([{ followedPlan: true }, { followedPlan: true }])).toBe(true);
    expect(dayPlanFollowedDefault([{ followedPlan: true }, { followedPlan: false }])).toBe(false);
    expect(dayPlanFollowedDefault([{ followedPlan: true }, { followedPlan: null }])).toBeNull();
  });
});

describe("processFacts (weekly review)", () => {
  it("shows the waited percentage from 10 typed entries", () => {
    const lines = processFacts({
      entryTypes: [...Array(6).fill("waited"), ...Array(4).fill("forced")],
      waitedTargetPct: 70,
      noTradeDaysWaited: 2,
    });
    expect(lines[0]).toBe("Entries: 60% waited (6 waited, 4 forced), target 70%, below target");
    expect(lines[1]).toContain("no-trade days (waited for the setup): 2");
  });
  it("says tracking below 10 and nothing typed when empty", () => {
    expect(
      processFacts({
        entryTypes: ["waited", "forced"],
        waitedTargetPct: 70,
        noTradeDaysWaited: 0,
      })[0],
    ).toContain("tracking");
    expect(processFacts({ entryTypes: [null], waitedTargetPct: 70, noTradeDaysWaited: 0 })[0]).toBe(
      "Entries: no entry typed yet",
    );
  });
});
