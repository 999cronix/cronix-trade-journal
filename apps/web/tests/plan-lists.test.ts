import { describe, it, expect } from "vitest";
import {
  mirrorTarget,
  parseTargets,
  targetLabel,
  transitionError,
  validSteps,
  validTargets,
} from "@/lib/plan-lists";

describe("validTargets", () => {
  it("accepts empty and multi-row lists", () => {
    expect(validTargets([])).toBe(true);
    expect(validTargets([{ price: 1 }, { price: 2, closePct: 50 }])).toBe(true);
  });

  it("rejects bad prices and percentages", () => {
    expect(validTargets([{ price: NaN }])).toBe(false);
    expect(validTargets([{ price: 1, closePct: 150 }])).toBe(false);
  });
});

describe("validSteps", () => {
  it("accepts known actions and rejects unknown ones or long triggers", () => {
    expect(validSteps([{ when: "TP1 hit", action: "break_even" }])).toBe(true);
    expect(validSteps([{ when: "x", action: "explode" }])).toBe(false);
    expect(validSteps([{ when: "x".repeat(301), action: "note" }])).toBe(false);
  });
});

describe("parseTargets", () => {
  it("falls back to the legacy target as TP1", () => {
    expect(parseTargets("[]", 100)).toEqual([{ price: 100 }]);
    expect(parseTargets("[]", null)).toEqual([]);
  });

  it("prefers the stored list", () => {
    expect(parseTargets('[{"price":5}]', 100)).toEqual([{ price: 5 }]);
  });

  it("labels targets by order", () => {
    expect(targetLabel(0)).toBe("TP1");
    expect(targetLabel(2)).toBe("TP3");
  });
});

describe("mirrorTarget", () => {
  it("mirrors the first row", () => {
    expect(mirrorTarget([{ price: 5 }, { price: 9 }])).toBe(5);
    expect(mirrorTarget([])).toBe(null);
  });
});

describe("transitionError", () => {
  it("requires a reason for not_triggered, missed and cancelled", () => {
    expect(transitionError("missed", "")).toEqual(expect.any(String));
    expect(transitionError("missed", "   ")).toEqual(expect.any(String));
    expect(transitionError("missed", "chased")).toBe(null);
  });

  it("needs no reason for planned or executed", () => {
    expect(transitionError("planned", "")).toBe(null);
    expect(transitionError("executed", "")).toBe(null);
  });
});
