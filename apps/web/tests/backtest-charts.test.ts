import { describe, expect, it } from "vitest";
import { rHistogram } from "../src/lib/backtest-charts";

describe("rHistogram", () => {
  it("is empty without finite values", () => {
    expect(rHistogram([])).toEqual([]);
    expect(rHistogram([Number.NaN])).toEqual([]);
  });
  it("buckets by 0.5R and keeps empty buckets between", () => {
    const bins = rHistogram([-1, -0.2, 0, 2.4]);
    expect(bins.map((b) => b.from)).toEqual([-1, -0.5, 0, 0.5, 1, 1.5, 2]);
    expect(bins.map((b) => b.count)).toEqual([1, 1, 1, 0, 0, 0, 1]);
    expect(bins.reduce((a, b) => a + b.count, 0)).toBe(4);
  });
  it("puts an edge value in the upper bucket", () => {
    expect(rHistogram([1], 0.5).find((b) => b.count)?.from).toBe(1);
  });
});
