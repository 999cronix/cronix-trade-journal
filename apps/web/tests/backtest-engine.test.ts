import { describe, it, expect } from "vitest";
import {
  closeManually,
  computeBacktestMetrics,
  executionAssumptions,
  DEFAULT_MAKER_FEE_BPS,
  DEFAULT_TAKER_FEE_BPS,
  settleTrade,
  stepBarSimulation,
  type EngineConfig,
  type SimOrder,
  type SimPosition,
} from "@/lib/backtest-engine";
import type { Candle } from "@/lib/backtest";

const bar = (t: number, open: number, high: number, low: number, close = open): Candle => ({
  timestamp: t,
  open,
  high,
  low,
  close,
});
/** Round numbers: 1 point = 1 dollar per contract, tick 1, no costs unless a test sets them. */
const FREE: EngineConfig = {
  tick: 1,
  pointValue: 1,
  takerFeeBps: 0,
  makerFeeBps: 0,
  slippageTicks: 0,
};
const pos = (over: Partial<SimPosition> = {}): SimPosition => ({
  id: "p",
  dir: "LONG",
  entry: 100,
  initialStop: 90,
  stop: 90,
  stopSince: 0,
  contracts: 10,
  entryAt: 0,
  targets: [{ price: 120, qty: 10, since: 0 }],
  breakevenOnFirstTarget: false,
  maePts: 0,
  mfePts: 0,
  exits: [],
  entryFee: 0,
  entrySlippageCost: 0,
  ...over,
});
const run = (p: SimPosition, b: Candle, config = FREE) => stepBarSimulation([p], [], b, config);

describe("defaults", () => {
  it("uses 4.5 bps taker and 1.5 bps maker", () => {
    expect(DEFAULT_TAKER_FEE_BPS).toBe(4.5);
    expect(DEFAULT_MAKER_FEE_BPS).toBe(1.5);
  });
});

describe("stop and target in the same bar (BT-04)", () => {
  it("counts a bar that touches both as the stop, exactly -1R (the spec case)", () => {
    const long = pos({
      entry: 95000,
      initialStop: 94200,
      stop: 94200,
      targets: [{ price: 97500, qty: 10, since: 0 }],
    });
    const { closed, positions } = run(long, bar(60, 95000, 98000, 94000));
    expect(positions).toHaveLength(0);
    expect(closed).toHaveLength(1);
    expect(closed[0]!.exitReason).toBe("stop");
    expect(closed[0]!.exits).toEqual([
      expect.objectContaining({ price: 94200, qty: 10, reason: "stop" }),
    ]);
    expect(closed[0]!.r).toBeCloseTo(-1, 10);
  });

  it("does the same for a short", () => {
    const short = pos({
      dir: "SHORT",
      entry: 100,
      initialStop: 110,
      stop: 110,
      targets: [{ price: 80, qty: 10, since: 0 }],
    });
    const { closed } = run(short, bar(60, 100, 112, 79));
    expect(closed[0]!.exitReason).toBe("stop");
    expect(closed[0]!.r).toBeCloseTo(-1, 10);
  });

  it("takes the target when only the target is touched", () => {
    const { closed } = run(pos(), bar(60, 100, 121, 99));
    expect(closed[0]!.exitReason).toBe("target");
    expect(closed[0]!.r).toBeCloseTo(2, 10);
  });

  it("does not exit on the entry bar itself (same rule as the replay walk)", () => {
    const { positions, closed } = run(pos({ entryAt: 60 }), bar(60, 100, 200, 1));
    expect(closed).toHaveLength(0);
    expect(positions).toHaveLength(1);
  });
});

describe("gap fills (BT-05)", () => {
  it("fills a stop at the open when the bar gaps through it", () => {
    const { closed } = run(pos(), bar(60, 85, 88, 80));
    expect(closed[0]!.exits[0]!.price).toBe(85);
    expect(closed[0]!.r).toBeCloseTo(-1.5, 10);
  });

  it("fills a short's stop at the open when it gaps up", () => {
    const short = pos({
      dir: "SHORT",
      initialStop: 110,
      stop: 110,
      targets: [{ price: 80, qty: 10, since: 0 }],
    });
    const { closed } = run(short, bar(60, 115, 118, 112));
    expect(closed[0]!.exits[0]!.price).toBe(115);
    expect(closed[0]!.r).toBeCloseTo(-1.5, 10);
  });

  it("fills a target that is gapped over at the better open", () => {
    const { closed } = run(pos(), bar(60, 125, 130, 124));
    expect(closed[0]!.exits[0]!.price).toBe(125);
    expect(closed[0]!.exitReason).toBe("target");
  });

  it("fills a stop entry at the open when it gaps through the trigger", () => {
    const order: SimOrder = {
      id: "o",
      dir: "LONG",
      type: "stop",
      price: 100,
      contracts: 1,
      stop: 90,
      targets: [{ price: 120, qty: 1, since: 0 }],
      breakevenOnFirstTarget: false,
    };
    const { positions } = stepBarSimulation([], [order], bar(60, 105, 106, 104), FREE);
    expect(positions[0]!.entry).toBe(105);
  });

  it("fills a limit entry at the limit, or better at the open on a gap", () => {
    const order: SimOrder = {
      id: "o",
      dir: "LONG",
      type: "limit",
      price: 100,
      contracts: 1,
      stop: 90,
      targets: [],
      breakevenOnFirstTarget: false,
    };
    expect(stepBarSimulation([], [order], bar(60, 103, 104, 99), FREE).positions[0]!.entry).toBe(
      100,
    );
    expect(stepBarSimulation([], [order], bar(60, 97, 99, 96), FREE).positions[0]!.entry).toBe(97);
  });

  it("keeps an order that the bar does not reach", () => {
    const order: SimOrder = {
      id: "o",
      dir: "LONG",
      type: "limit",
      price: 100,
      contracts: 1,
      stop: 90,
      targets: [],
      breakevenOnFirstTarget: false,
    };
    const out = stepBarSimulation([], [order], bar(60, 105, 106, 101), FREE);
    expect(out.positions).toHaveLength(0);
    expect(out.orders).toHaveLength(1);
  });
});

describe("fees and slippage (BT-08..11)", () => {
  const costly: EngineConfig = { ...FREE, takerFeeBps: 10, makerFeeBps: 2, slippageTicks: 2 };

  it("charges maker on a limit entry and a target, no slippage on either", () => {
    const order: SimOrder = {
      id: "o",
      dir: "LONG",
      type: "limit",
      price: 100,
      contracts: 10,
      stop: 90,
      targets: [{ price: 120, qty: 10, since: 0 }],
      breakevenOnFirstTarget: false,
    };
    const entered = stepBarSimulation([], [order], bar(0, 101, 102, 99), costly);
    const p = entered.positions[0]!;
    expect(p.entry).toBe(100);
    expect(p.entryFee).toBeCloseTo(0.2, 10); // 2 bps of 1000
    const { closed } = stepBarSimulation([p], [], bar(60, 110, 121, 109), costly);
    const c = closed[0]!;
    expect(c.exits[0]!.price).toBe(120);
    expect(c.exits[0]!.liquidity).toBe("maker");
    // gross 20 * 10 = 200; fees 2 bps of 1000 + 2 bps of 1200
    expect(c.grossPnl).toBeCloseTo(200, 10);
    expect(c.fees).toBeCloseTo(0.2 + 0.24, 10);
    expect(c.slippageCost).toBe(0);
    expect(c.netPnl).toBeCloseTo(200 - 0.44, 10);
  });

  it("charges taker plus adverse slippage on a stop exit", () => {
    const entered = stepBarSimulation(
      [],
      [
        {
          id: "o",
          dir: "LONG",
          type: "market",
          price: 100,
          contracts: 10,
          stop: 90,
          targets: [],
          breakevenOnFirstTarget: false,
        },
      ],
      bar(0, 100, 101, 99),
      costly,
    );
    const p = entered.positions[0]!;
    expect(p.entry).toBe(102); // market buy slips 2 ticks up
    expect(p.entryFee).toBeCloseTo(1.02, 10); // 10 bps of 1020
    const { closed } = stepBarSimulation([p], [], bar(60, 100, 101, 85), costly);
    const c = closed[0]!;
    expect(c.exits[0]!.price).toBe(88); // stop 90 slips 2 ticks down
    expect(c.exits[0]!.liquidity).toBe("taker");
    expect(c.grossPnl).toBeCloseTo((88 - 102) * 10, 10);
    expect(c.slippageCost).toBeCloseTo(2 * 10 + 2 * 10, 10); // two fills, 2 pts * 10 contracts each
    expect(c.fees).toBeCloseTo(p.entryFee + (88 * 10 * 10) / 10_000, 10);
    expect(c.netPnl).toBeCloseTo(c.grossPnl - c.fees, 10);
  });

  it("slips a short sell up/down the right way", () => {
    const entered = stepBarSimulation(
      [],
      [
        {
          id: "o",
          dir: "SHORT",
          type: "market",
          price: 100,
          contracts: 1,
          stop: 110,
          targets: [],
          breakevenOnFirstTarget: false,
        },
      ],
      bar(0, 100, 101, 99),
      costly,
    );
    expect(entered.positions[0]!.entry).toBe(98);
    const closed = closeManually(entered.positions[0]!, 90, 60, costly);
    expect(closed.exits[0]!.price).toBe(92); // buy back slips up
  });

  it("uses a stop-order entry as taker with slippage", () => {
    const entered = stepBarSimulation(
      [],
      [
        {
          id: "o",
          dir: "LONG",
          type: "stop",
          price: 100,
          contracts: 1,
          stop: 90,
          targets: [],
          breakevenOnFirstTarget: false,
        },
      ],
      bar(0, 99, 101, 98),
      costly,
    );
    expect(entered.positions[0]!.entry).toBe(102);
  });

  it("matches a hand calculation via settleTrade", () => {
    const s = settleTrade(
      {
        dir: "LONG",
        entry: 100,
        initialStop: 90,
        contracts: 2,
        exits: [{ price: 110, qty: 2, at: 1, reason: "target", liquidity: "maker" }],
        entryLiquidity: "taker",
      },
      { ...FREE, pointValue: 20, takerFeeBps: 4.5, makerFeeBps: 1.5 },
    );
    // gross (110-100)*2*20 = 400; fees 4.5bps of 100*20*2=4000 -> 1.8, 1.5bps of 110*20*2=4400 -> 0.66
    expect(s.grossPnl).toBeCloseTo(400, 10);
    expect(s.fees).toBeCloseTo(1.8 + 0.66, 10);
    expect(s.netPnl).toBeCloseTo(400 - 2.46, 10);
    expect(s.r).toBeCloseTo(1, 10);
    expect(s.netR).toBeCloseTo((400 - 2.46) / (10 * 2 * 20), 10);
  });
});

describe("partial exits and break-even (BT-16..19)", () => {
  const ladder = () =>
    pos({
      targets: [
        { price: 110, qty: 5, since: 0 },
        { price: 130, qty: 5, since: 0 },
      ],
      breakevenOnFirstTarget: true,
    });

  it("closes half at TP1, keeps the rest and moves the stop to break-even", () => {
    const { positions, closed } = run(ladder(), bar(60, 100, 112, 99));
    expect(closed).toHaveLength(0);
    const p = positions[0]!;
    expect(p.exits).toEqual([expect.objectContaining({ price: 110, qty: 5, reason: "target" })]);
    expect(p.stop).toBe(100);
    expect(p.stopSince).toBe(60);
  });

  it("does not let the moved stop act retroactively on the bar that filled TP1", () => {
    // low 95 would hit break-even 100, but the stop only counts from the next bar
    const { closed } = run(ladder(), bar(60, 100, 112, 95));
    expect(closed).toHaveLength(0);
  });

  it("stops the runner out at break-even on a later bar: +0.5R in total", () => {
    const first = run(ladder(), bar(60, 100, 112, 99)).positions[0]!;
    const { closed } = run(first, bar(120, 105, 106, 99));
    const c = closed[0]!;
    expect(c.exitReason).toBe("stop");
    expect(c.exits.map((e) => [e.price, e.qty])).toEqual([
      [110, 5],
      [100, 5],
    ]);
    expect(c.grossPnl).toBeCloseTo(50, 10);
    expect(c.r).toBeCloseTo(0.5, 10);
  });

  it("closes both targets on one big bar, reason target", () => {
    const { closed } = run(ladder(), bar(60, 100, 135, 99));
    expect(closed[0]!.exitReason).toBe("target");
    expect(closed[0]!.r).toBeCloseTo((5 * 10 + 5 * 30) / 10 / 10, 10);
  });

  it("without the break-even flag the original stop stays", () => {
    const p = run(
      pos({
        targets: [
          { price: 110, qty: 5, since: 0 },
          { price: 130, qty: 5, since: 0 },
        ],
      }),
      bar(60, 100, 112, 99),
    ).positions[0]!;
    expect(p.stop).toBe(90);
  });

  it("closeManually closes the open rest at a given price", () => {
    const first = run(ladder(), bar(60, 100, 112, 99)).positions[0]!;
    const c = closeManually(first, 120, 180, FREE);
    expect(c.exitReason).toBe("manual");
    expect(c.exits.map((e) => e.qty)).toEqual([5, 5]);
    expect(c.grossPnl).toBeCloseTo(5 * 10 + 5 * 20, 10);
  });
});

describe("MAE / MFE tracking (BT-81)", () => {
  it("keeps the running worst and best excursion across bars, in R", () => {
    let p = pos({ targets: [{ price: 150, qty: 10, since: 0 }] });
    p = run(p, bar(60, 100, 108, 96)).positions[0]!; // +8 / -4
    p = run(p, bar(120, 105, 112, 93)).positions[0]!; // +12 / -7
    p = run(p, bar(180, 100, 104, 98)).positions[0]!; // nothing new
    expect(p.mfePts).toBe(12);
    expect(p.maePts).toBe(7);
    const c = closeManually(p, 101, 240, FREE);
    expect(c.mfeR).toBeCloseTo(1.2, 10);
    expect(c.maeR).toBeCloseTo(0.7, 10);
  });

  it("records the stop distance as the MAE of a stopped trade and no MFE from the stop bar", () => {
    const { closed } = run(pos(), bar(60, 100, 115, 85));
    expect(closed[0]!.maeR).toBeCloseTo(1, 10);
    expect(closed[0]!.mfeR).toBe(0);
  });

  it("tracks a short's excursions the other way round", () => {
    const short = pos({
      dir: "SHORT",
      initialStop: 110,
      stop: 110,
      targets: [{ price: 50, qty: 10, since: 0 }],
    });
    const p = run(short, bar(60, 100, 104, 92)).positions[0]!;
    expect(p.mfePts).toBe(8);
    expect(p.maePts).toBe(4);
  });
});

describe("computeBacktestMetrics (BT-44..45, BT-75..78)", () => {
  const t = (pnl: number, r: number, exitAt: number, entryAt = exitAt - 1000) => ({
    direction: "LONG" as const,
    pnl,
    r,
    entryAt,
    exitAt,
  });

  it("returns finite numbers and nulls for an empty or all-winning list", () => {
    const empty = computeBacktestMetrics([], 10_000);
    expect(empty.trades).toBe(0);
    expect(empty.profitFactor).toBeNull();
    expect(empty.sharpe).toBeNull();
    const wins = computeBacktestMetrics([t(100, 1, 1), t(100, 1, 2)], 10_000);
    expect(wins.profitFactor).toBeNull(); // no loss: no Infinity
    expect(wins.sortino).toBeNull();
    for (const v of Object.values(wins))
      if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
  });

  it("computes expectancy, profit factor and streaks by hand", () => {
    const m = computeBacktestMetrics(
      [t(200, 2, 1), t(-100, -1, 2), t(-100, -1, 3), t(100, 1, 4), t(300, 3, 5)],
      10_000,
    );
    expect(m.trades).toBe(5);
    expect(m.winRate).toBeCloseTo(0.6, 10);
    expect(m.expectancyR).toBeCloseTo(0.8, 10);
    expect(m.expectancyMoney).toBeCloseTo(80, 10);
    expect(m.profitFactor).toBeCloseTo(600 / 200, 10);
    expect(m.maxWinStreak).toBe(2);
    expect(m.maxLossStreak).toBe(2);
  });

  it("measures max drawdown from the equity peak in percent, money and R", () => {
    const m = computeBacktestMetrics(
      [t(1000, 2, 1), t(-500, -1, 2), t(-500, -1, 3), t(300, 1, 4)],
      10_000,
    );
    // equity 10000 -> 11000 -> 10500 -> 10000 -> 10300; peak 11000, trough 10000
    expect(m.maxDrawdownMoney).toBeCloseTo(1000, 10);
    expect(m.maxDrawdownPct).toBeCloseTo(1000 / 11000, 10);
    // cumulative R 2, 1, 0, 1: peak 2, trough 0
    expect(m.maxDrawdownR).toBeCloseTo(2, 10);
  });

  it("averages the holding time", () => {
    const m = computeBacktestMetrics([t(1, 1, 5000, 1000), t(1, 1, 9000, 5000)], 1000);
    expect(m.avgHoldMs).toBe(4000);
  });

  it("computes Sharpe and Sortino from per-trade returns on the balance before the trade", () => {
    const m = computeBacktestMetrics(
      [t(100, 1, 1), t(-50, -0.5, 2), t(100, 1, 3), t(-50, -0.5, 4)],
      1000,
    );
    const balances = [1000, 1100, 1050, 1150];
    const pnls = [100, -50, 100, -50];
    const rets = pnls.map((p, i) => p / balances[i]!);
    const mean = rets.reduce((a, b) => a + b, 0) / 4;
    const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / 3);
    const dd = Math.sqrt(rets.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / 4);
    expect(m.sharpe).toBeCloseTo(mean / sd, 10);
    expect(m.sortino).toBeCloseTo(mean / dd, 10);
  });

  it("gives no Sharpe for identical returns (zero deviation) and for a single trade", () => {
    expect(computeBacktestMetrics([t(10, 1, 1)], 1000).sharpe).toBeNull();
    expect(computeBacktestMetrics([t(0, 0, 1), t(0, 0, 2)], 1000).sharpe).toBeNull();
  });

  it("sorts trades by exit time before it walks the equity", () => {
    const m = computeBacktestMetrics([t(-500, -1, 3), t(1000, 2, 1), t(-500, -1, 2)], 10_000);
    expect(m.maxDrawdownMoney).toBeCloseTo(1000, 10);
  });
});

describe("execution assumptions (BT-90)", () => {
  it("states the intra-bar and gap rules in both models, and the costs of the chosen one", () => {
    const classic = executionAssumptions("classic", {
      takerFeeBps: 4.5,
      makerFeeBps: 1.5,
      slippageTicks: 0,
    });
    expect(classic.join(" ")).toMatch(/Stop zuerst/);
    expect(classic.join(" ")).toMatch(/Eröffnungskurs/);
    expect(classic.join(" ")).toMatch(/Round-Turn/);
    const real = executionAssumptions("realistic", {
      takerFeeBps: 6,
      makerFeeBps: 2,
      slippageTicks: 3,
    });
    expect(real.join(" ")).toMatch(/6 bps Taker/);
    expect(real.join(" ")).toMatch(/2 bps Maker/);
    expect(real.join(" ")).toMatch(/3 Tick/);
  });
});
