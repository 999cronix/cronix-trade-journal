import { describe, expect, it } from "vitest";
import { compareSnapshots, summarizePositions } from "../src/lib/positions-summary";

const p = (symbol: string, quantity: number, marketValue: number | null, currency = "USD") => ({
  symbol,
  quantity,
  marketValue,
  unrealizedPnl: null,
  currency,
});

describe("summarizePositions", () => {
  it("weights each row by absolute market value and flags a cluster above 25%", () => {
    const s = summarizePositions([p("A", 1, 700), p("B", 1, -200), p("C", 1, 100)]);
    expect(s.weights).toEqual([70, 20, 10]);
    expect(s.totalMarketValue).toBe(600);
    expect(s.concentration).toEqual([{ symbol: "A", weightPct: 70 }]);
  });
  it("gives no weights across several currencies instead of a wrong number", () => {
    const s = summarizePositions([p("A", 1, 100), p("B", 1, 100, "EUR")]);
    expect(s.weights).toEqual([null, null]);
    expect(s.mixedCurrency).toBe(true);
  });
  it("gives no weight to rows without a value", () => {
    expect(summarizePositions([p("A", 1, null), p("B", 1, 50)]).weights).toEqual([null, 100]);
  });
});

describe("compareSnapshots", () => {
  it("lists new, closed and resized positions against the previous snapshot", () => {
    const changes = compareSnapshots(
      [p("A", 1, 1), p("B", 5, 1), p("N", 2, 1)],
      [p("A", 1, 1), p("B", 3, 1), p("X", 4, 1)],
    );
    expect(changes).toEqual([
      { symbol: "B", status: "changed", quantityDelta: 2 },
      { symbol: "N", status: "new", quantityDelta: 2 },
      { symbol: "X", status: "closed", quantityDelta: -4 },
    ]);
  });
});
