import { describe, expect, it } from "vitest";
import { snapAngle } from "@/lib/backtest-snap";

const o = { x: 100, y: 100 };

describe("snapAngle", () => {
  it("makes a nearly horizontal line exactly horizontal", () => {
    expect(snapAngle(o, { x: 200, y: 108 })).toEqual({ x: 200, y: 100 });
  });
  it("makes a nearly vertical line exactly vertical", () => {
    expect(snapAngle(o, { x: 94, y: 40 })).toEqual({ x: 100, y: 40 });
  });
  it("snaps to the diagonal", () => {
    const p = snapAngle(o, { x: 180, y: 160 });
    expect(p.x - o.x).toBeCloseTo(p.y - o.y, 6);
    expect(p.x - o.x).toBeCloseTo(70, 6);
  });
  it("works to the left and downwards-left", () => {
    expect(snapAngle(o, { x: 20, y: 93 })).toEqual({ x: 20, y: 100 });
    const p = snapAngle(o, { x: 30, y: 168 });
    expect(p.x - o.x).toBeCloseTo(-(p.y - o.y), 6);
  });
  it("leaves a zero-length line alone", () => {
    expect(snapAngle(o, o)).toEqual(o);
  });
});
