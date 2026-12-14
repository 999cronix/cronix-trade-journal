import { describe, expect, it } from "vitest";
import { compareBacktestLive, type ComparableTrade } from "../src/lib/backtest-vs-live";

const t = (r: number, direction: "long" | "short" = "long"): ComparableTrade => ({
  direction,
  pnl: r * 100,
  r,
});

describe("compareBacktestLive", () => {
  it("compares in R, split by direction", () => {
    const res = compareBacktestLive([t(2), t(-1), t(3, "short")], [t(1), t(-1, "short")]);
    expect(res.backtest.all).toMatchObject({ trades: 3, avgR: 4 / 3, profitFactor: 5 });
    expect(res.backtest.short.trades).toBe(1);
    expect(res.live.all.winRate).toBe(0.5);
    expect(res.verdict.kind).toBe("too-few");
  });

  it("judges only with enough live trades that have a stop", () => {
    const backtest = Array.from({ length: 30 }, (_, i) => t(i % 2 ? 2 : -1));
    const holds = Array.from({ length: 20 }, (_, i) => t(i % 2 ? 1.9 : -1));
    const weak = Array.from({ length: 20 }, (_, i) => t(i % 2 ? 1 : -1));
    expect(compareBacktestLive(backtest, holds).verdict.kind).toBe("holds");
    expect(compareBacktestLive(backtest, weak).verdict.kind).toBe("weaker");
    const noStops = holds.map((x) => ({ ...x, r: null }));
    expect(compareBacktestLive(backtest, noStops).verdict.kind).toBe("too-few");
  });
});
