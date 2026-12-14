import { describe, it, expect } from "vitest";
import {
  contractsForLeverage,
  contractsForRisk,
  fillPrice,
  strategyReport,
  tradePnl,
  breakEvenStop,
  CONTRACTS,
  costPerUnit,
  floorStep,
  isStep,
  walkPosition,
  type Candle,
  type OpenPosition,
} from "@/lib/backtest";

const bar = (t: number, open: number, high: number, low: number, close = open): Candle => ({
  timestamp: t,
  open,
  high,
  low,
  close,
});
const long = (over: Partial<OpenPosition> = {}): OpenPosition => ({
  dir: "LONG",
  entry: 100,
  stop: 90,
  target: 120,
  entryAt: 0,
  stopSince: 0,
  targetSince: 0,
  ...over,
});

describe("contractsForRisk", () => {
  it("sizes whole contracts to the risk budget", () => {
    // 1% of 50k = 500; 10 pts × $20 = 200 per contract → 2
    expect(contractsForRisk(50_000, 1, 100, 90, 20)).toBe(2);
  });
  it("returns 0 without a stop distance", () => {
    expect(contractsForRisk(50_000, 1, 100, 100, 20)).toBe(0);
  });
});

describe("gold in lots", () => {
  it("sizes in 0.01 lots and checks the step", () => {
    // 1% of 10k = 100; $2 stop × $100 per lot = 200 per lot → 0.5 lots
    expect(contractsForRisk(10_000, 1, 2400, 2398, 100, 0.01)).toBe(0.5);
    expect(contractsForRisk(10_000, 1, 2400, 2397, 100, 0.01)).toBe(0.33);
    expect(floorStep(0.079999, 0.01)).toBe(0.07);
    expect(isStep(0.05, 0.01)).toBe(true);
    expect(isStep(0.055, 0.01)).toBe(false);
    expect(isStep(2, 1)).toBe(true);
  });

  it("costs grow with the size: commission plus spread per lot", () => {
    expect(costPerUnit(CONTRACTS.XAU)).toBe(27); // $7 + 0.20 × 100
    expect(costPerUnit(CONTRACTS.NQ)).toBe(9.5); // $4.50 + 0.25 × 20
  });

  it("puts the break-even stop where the trade nets zero after costs", () => {
    // NQ: $9.50 per contract = 0.475 pts → 0.5 (two ticks) past the entry
    expect(breakEvenStop("LONG", 18_000, CONTRACTS.NQ)).toBe(18_000.5);
    expect(breakEvenStop("SHORT", 18_000, CONTRACTS.NQ)).toBe(17_999.5);
    // gold: $27 per lot = 0.27 $ per oz
    expect(breakEvenStop("LONG", 2400, CONTRACTS.XAU)).toBe(2400.27);
    const net = tradePnl("LONG", 2400, 2400.27, 0.5, 100, costPerUnit(CONTRACTS.XAU)).net;
    expect(net).toBeCloseTo(0, 6);
  });
});

describe("contractsForLeverage", () => {
  it("caps contracts at balance × leverage over the contract notional", () => {
    // 10k × 20 = 200k buying power; MNQ at 18,000 = 36k notional → 5
    expect(contractsForLeverage(10_000, 20, 18_000, 2)).toBe(5);
    expect(contractsForLeverage(10_000, 20, 18_000, 20)).toBe(0);
  });
});

describe("fillPrice", () => {
  it("fills a buy limit at the level, or at a better gap open", () => {
    expect(fillPrice("LONG", "limit", 100, bar(1, 105, 106, 99))).toBe(100);
    expect(fillPrice("LONG", "limit", 100, bar(1, 97, 101, 96))).toBe(97);
    expect(fillPrice("LONG", "limit", 100, bar(1, 105, 106, 101))).toBeNull();
  });
  it("fills a sell stop at the level, or at a worse gap open", () => {
    expect(fillPrice("SHORT", "stop", 100, bar(1, 102, 103, 99))).toBe(100);
    expect(fillPrice("SHORT", "stop", 100, bar(1, 95, 96, 94))).toBe(95);
    expect(fillPrice("SHORT", "stop", 100, bar(1, 102, 103, 101))).toBeNull();
  });
});

describe("walkPosition", () => {
  it("exits at the target and tracks excursions", () => {
    const w = walkPosition(long(), [bar(1, 100, 110, 95), bar(2, 110, 121, 108)]);
    expect(w.exit).toEqual({ price: 120, at: 2, reason: "target" });
    expect(w.mfe).toBe(20);
    expect(w.mae).toBe(5);
  });
  it("prefers the stop when one bar touches both levels", () => {
    expect(walkPosition(long(), [bar(1, 100, 125, 85)]).exit?.reason).toBe("stop");
  });
  it("fills a gap through the stop at the open", () => {
    expect(walkPosition(long(), [bar(1, 80, 82, 78)]).exit?.price).toBe(80);
  });
  it("ignores bars up to the entry and before a stop move", () => {
    const w = walkPosition(long({ entryAt: 1, stop: 100, stopSince: 2 }), [
      bar(1, 100, 101, 80),
      bar(2, 100, 101, 99),
      bar(3, 100, 101, 99),
    ]);
    expect(w.exit).toEqual({ price: 100, at: 3, reason: "stop" });
  });
  it("stays open without a touch", () => {
    expect(walkPosition(long({ target: null }), [bar(1, 100, 130, 95)]).exit).toBeNull();
  });
});

describe("tradePnl", () => {
  it("nets commission per contract", () => {
    expect(tradePnl("SHORT", 100, 90, 2, 20, 4)).toEqual({ gross: 400, commission: 8, net: 392 });
  });
});

describe("strategyReport", () => {
  it("summarizes win rate, profit factor, drawdown and equity", () => {
    const r = strategyReport(
      [
        { direction: "LONG", pnl: 200, r: 2, exitAt: 1 },
        { direction: "SHORT", pnl: -100, r: -1, exitAt: 2 },
        { direction: "LONG", pnl: -100, r: -1, exitAt: 3 },
        { direction: "LONG", pnl: 300, r: 3, exitAt: 4 },
      ],
      10_000,
    );
    expect(r.all.trades).toBe(4);
    expect(r.all.winRate).toBe(0.5);
    expect(r.all.profitFactor).toBe(2.5);
    expect(r.endBalance).toBe(10_300);
    expect(r.maxDrawdown).toBe(200);
    expect(r.maxConsecutiveLosses).toBe(2);
    expect(r.long.trades).toBe(3);
    expect(r.short.netPnl).toBe(-100);
    expect(r.equity.map((p) => p.balance)).toEqual([10_000, 10_200, 10_100, 10_000, 10_300]);
  });
  it("has no profit factor without losses", () => {
    expect(
      strategyReport([{ direction: "LONG", pnl: 50, r: 1, exitAt: 1 }], 1000).all.profitFactor,
    ).toBeNull();
  });
});
