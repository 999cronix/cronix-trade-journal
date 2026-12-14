import { describe, it, expect } from "vitest";
import { planMatches, planMetrics, planVsActual, pointValue } from "@/lib/trade-plan";

const levels = {
  direction: "long" as const,
  entry: 100,
  stop: 90,
  target: 130,
  size: 2,
  riskAmount: null,
};

describe("pointValue", () => {
  it("uses Settings multipliers before the futures table", () => {
    expect(pointValue("NQ")).toBe(20);
    expect(pointValue("mnqz2026")).toBe(2);
    expect(pointValue("ES1!")).toBe(50);
    expect(pointValue("NQ", { NQ: 5 })).toBe(5);
    expect(pointValue("AAPL")).toBeNull();
  });
});

describe("planMetrics", () => {
  it("derives R:R and dollar risk from size × point value", () => {
    const m = planMetrics(levels, 20);
    expect(m).toMatchObject({ riskPts: 10, rewardPts: 30, rr: 3, riskUsd: 400, rewardUsd: 1200 });
    expect(m.error).toBe("");
  });
  it("prefers a manual dollar risk", () => {
    expect(planMetrics({ ...levels, riskAmount: 250 }, 20).riskUsd).toBe(250);
  });
  it("flags levels on the wrong side", () => {
    expect(planMetrics({ ...levels, stop: 110 }, 20).error).toMatch(/below/);
    expect(planMetrics({ ...levels, direction: "short", stop: 110 }, 20).error).toMatch(/below/);
    expect(planMetrics({ ...levels, direction: "short", stop: 110, target: 80 }, 20).rr).toBe(2);
  });
  it("stays empty until the levels are filled in", () => {
    expect(planMetrics({ ...levels, entry: null }, 20)).toMatchObject({ rr: null, riskUsd: null });
  });
});

describe("planVsActual", () => {
  it("reports slippage, size and realised R", () => {
    const trade = {
      direction: "long" as const,
      avgEntry: 101,
      avgExit: 130,
      quantity: 3,
      netPnl: 800,
      stopLoss: 88,
    };
    expect(planVsActual(levels, 400, trade)).toEqual({
      sameDirection: true,
      entrySlip: 1,
      sizeDiff: 1,
      stopMoved: true,
      r: 2,
    });
  });
});

describe("planMatches", () => {
  const plan = {
    symbol: "NQ",
    thesis: "London sweep into 15m FVG",
    confluences: ["PDH", "SMT"],
    scenarios: [{ if: "news spike", then: "cancel order" }],
    invalidation: "",
    management: "",
    review: "",
    emotion: "Calm",
  };
  it("matches every word anywhere in the plan", () => {
    expect(planMatches(plan, "nq fvg")).toBe(true);
    expect(planMatches(plan, "smt cancel")).toBe(true);
    expect(planMatches(plan, "es")).toBe(false);
    expect(planMatches(plan, "silver bullet", "Silver Bullet")).toBe(true);
  });
});
