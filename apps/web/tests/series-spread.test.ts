import { describe, expect, it } from "vitest";
import type { AnnotatedTrade } from "@cronix/journal-core";
import { mirrorSplit } from "../src/lib/discipline";
import { isTracking, seriesInputs, simulateSpread, SERIES_RUNS } from "../src/lib/series-spread";

// stop 1 point away, 1 contract at multiplier 1: realized R = net P&L
const trade = (i: number, netPnl: number, mistakes: string[] = []): AnnotatedTrade => ({
  key: `t${i}`,
  accountId: "a",
  symbol: "NQ",
  direction: "long",
  status: netPnl > 0 ? "win" : netPnl < 0 ? "loss" : "breakeven",
  openedAt: `2026-09-01T13:00:00.000Z`,
  closedAt: `2026-09-01T14:00:00.000Z`,
  quantity: 1,
  openQuantity: 0,
  avgEntry: 100,
  avgExit: 100 + netPnl,
  grossPnl: netPnl,
  fees: 0,
  netPnl,
  executionCount: 2,
  executionIds: [],
  exits: [],
  contractMultiplier: 1,
  annotations: { mistakes, stopLoss: 99 },
});

describe("mirrorSplit (B-127)", () => {
  it("counts, win rate, expectancy and sums of followed and broken plans exactly", () => {
    const items = [
      ...[2, 1, -1].map((p, i) => ({ trade: trade(i, p), followed: true, emotion: null })),
      ...[-3, 1, -2, -1].map((p, i) => ({
        trade: trade(10 + i, p, i < 3 ? ["Revenge"] : []),
        followed: false,
        emotion: null,
      })),
      { trade: trade(20, 5), followed: null, emotion: null },
    ];
    const m = mirrorSplit(items);
    expect(m.followed).toEqual({
      trades: 3,
      winRate: 2 / 3,
      expectancyR: 2 / 3,
      sumR: 2,
      netPnl: 2,
    });
    expect(m.broken).toEqual({
      trades: 4,
      winRate: 0.25,
      expectancyR: -1.25,
      sumR: -5,
      netPnl: -5,
    });
    // without the plan-breaking trades the sample would be 5 better
    expect(m.gap).toEqual({ netPnl: 5, r: 5 });
    expect(m.costByMistake).toEqual([
      { mistake: "Revenge", trades: 3, sumR: -4, netPnl: -4 },
      { mistake: "No mistake named", trades: 1, sumR: -1, netPnl: -1 },
    ]);
  });
  it("is empty without judged trades", () => {
    expect(
      mirrorSplit([{ trade: trade(1, 1), followed: null, emotion: null }]).followed.trades,
    ).toBe(0);
  });
});

describe("series spread (WB-28)", () => {
  const base = { winRate: 0.44, avgWinR: 2, avgLossR: 1, riskPct: 0.5, trades: 100 };
  it("draws 15 curves of n+1 points, the same every time", () => {
    const a = simulateSpread(base);
    expect(a.curves).toHaveLength(SERIES_RUNS);
    expect(a.curves[0]).toHaveLength(101);
    expect(a.curves[0]![0]).toBe(1);
    expect(simulateSpread(base)).toEqual(a);
    expect(simulateSpread({ ...base, trades: 50 }).curves[0]).toHaveLength(51);
  });
  it("orders min, median and max of the end results in percent", () => {
    const s = simulateSpread(base).summary;
    expect(s.min).toBeLessThanOrEqual(s.median);
    expect(s.median).toBeLessThanOrEqual(s.max);
    expect(s.max).toBeGreaterThan(s.min);
  });
  it("a fixed win and loss gives the compounded result exactly", () => {
    const s = simulateSpread({ ...base, winRate: 1, trades: 20 }).summary;
    expect(s.min).toBeCloseTo((Math.pow(1.01, 20) - 1) * 100, 6);
    expect(s.max).toBeCloseTo(s.min, 9);
  });
  it("clamps the trade count to 20..500", () => {
    expect(simulateSpread({ ...base, trades: 3 }).curves[0]).toHaveLength(21);
    expect(simulateSpread({ ...base, trades: 9999 }).curves[0]).toHaveLength(501);
  });
  it("calls a sample under 20 trades tracking, not proven", () => {
    expect(isTracking(19)).toBe(true);
    expect(isTracking(20)).toBe(false);
  });
  it("prefills from the own trades: win rate and average R of winners and losers", () => {
    const i = seriesInputs([trade(1, 2), trade(2, 4), trade(3, -1), trade(4, -1), trade(5, -1)]);
    expect(i).toEqual({ count: 5, winRate: 0.4, avgWinR: 3, avgLossR: 1 });
    expect(seriesInputs([trade(1, 1)])).toMatchObject({ count: 1, winRate: 1, avgLossR: null });
  });
});
