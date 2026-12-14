import { describe, expect, it } from "vitest";
import {
  invalidationSteps,
  MSS_STEP,
  parseLevel,
  rangePosition,
  positionLabel,
} from "../src/lib/outlook-structure";

describe("rangePosition", () => {
  it("is (price - low) / (high - low) in percent", () => {
    // the spec example: big 40 to 90, inner 55 to 75, price 62
    expect(Math.round(rangePosition(62, 90, 40)!)).toBe(44);
    expect(Math.round(rangePosition(62, 75, 55)!)).toBe(35);
  });
  it("is null without both values, with a flat or reversed range", () => {
    expect(rangePosition(62, null, 40)).toBeNull();
    expect(rangePosition(null, 90, 40)).toBeNull();
    expect(rangePosition(62, 40, 40)).toBeNull();
    expect(rangePosition(62, 40, 90)).toBeNull();
  });
  it("goes beyond 0 and 100 outside the range", () => {
    expect(rangePosition(100, 90, 40)).toBe(120);
    expect(rangePosition(30, 90, 40)).toBe(-20);
  });
  it("words both positions, and says nothing without any", () => {
    expect(positionLabel(62, { bigHigh: 90, bigLow: 40, innerHigh: 75, innerLow: 55 })).toBe(
      "Price at 44% of big range, 35% of inner range",
    );
    expect(positionLabel(62, { bigHigh: 90, bigLow: 40, innerHigh: null, innerLow: null })).toBe(
      "Price at 44% of big range",
    );
    expect(
      positionLabel(62, { bigHigh: null, bigLow: null, innerHigh: null, innerLow: null }),
    ).toBe("");
  });
});

describe("invalidationSteps", () => {
  it("starts with the MSS step, also for an empty outlook", () => {
    expect(invalidationSteps([])).toEqual([MSS_STEP]);
    expect(MSS_STEP).toContain("MSS: displace pivot");
  });
  it("keeps a first step that is already MSS, and puts MSS before anything else", () => {
    expect(invalidationSteps(["MSS: displace pivot 5 with a body close", "retest"])).toEqual([
      "MSS: displace pivot 5 with a body close",
      "retest",
    ]);
    expect(invalidationSteps(["retest"])).toEqual([MSS_STEP, "retest"]);
  });
});

describe("parseLevel", () => {
  it("reads comma or dot decimals, empty as null, junk as undefined", () => {
    expect(parseLevel("61.5")).toBe(61.5);
    expect(parseLevel("61,5")).toBe(61.5);
    expect(parseLevel(" ")).toBeNull();
    expect(parseLevel("abc")).toBeUndefined();
  });
});
