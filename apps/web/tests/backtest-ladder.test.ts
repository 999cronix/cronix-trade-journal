import { describe, expect, it } from "vitest";
import { averageExit, splitTargets, walkLadder, type Candle, type Ladder } from "@/lib/backtest";

const bar = (t: number, open: number, high: number, low: number): Candle => ({
  timestamp: t,
  open,
  high,
  low,
  close: open,
});
// short gold: entry 2400, stop 2403, TP1 2397 (50%), TP2 2394 (30%), TP3 2391 (20%)
const ladder = (over: Partial<Ladder> = {}): Ladder => ({
  dir: "SHORT",
  entry: 2400,
  stop: 2403,
  stopSince: 0,
  entryAt: 0,
  contracts: 1,
  targets: [
    { price: 2397, qty: 0.5, since: 0 },
    { price: 2394, qty: 0.3, since: 0 },
    { price: 2391, qty: 0.2, since: 0 },
  ],
  ...over,
});

describe("splitTargets", () => {
  it("splits in size steps and gives the rounding rest to the last target", () => {
    expect(splitTargets(0.47, [50, 30, 20], 0.01)).toEqual([0.23, 0.14, 0.1]);
    expect(splitTargets(3, [50, 50], 1)).toEqual([1, 2]);
    // a target too small for whole contracts gets nothing, so the ticket can refuse it
    expect(splitTargets(1, [50, 30, 20], 1)).toEqual([0, 0, 1]);
    // under 100 %: the rest is not assigned and rides to the stop or a manual close
    expect(splitTargets(1, [50], 0.01)).toEqual([0.5]);
  });
});

describe("walkLadder", () => {
  it("takes the targets one by one and ends on the last", () => {
    const w = walkLadder(ladder(), [
      bar(1, 2399, 2400, 2396.5), // TP1
      bar(2, 2397, 2398, 2393.5), // TP2
      bar(3, 2394, 2395, 2390), // TP3
    ]);
    expect(w.fills.map((f) => [f.index, f.price, f.at])).toEqual([
      [0, 2397, 1],
      [1, 2394, 2],
      [2, 2391, 3],
    ]);
    expect(w.exit).toEqual({ price: 2391, at: 3, reason: "target" });
  });

  it("closes the rest at the stop after a partial, and a filled target stays filled", () => {
    const first = walkLadder(ladder(), [bar(1, 2399, 2400, 2396.5)]);
    expect(first.fills).toHaveLength(1);
    expect(first.exit).toBeNull();
    const pos = ladder();
    pos.targets[0]!.filled = { price: 2397, at: 1 };
    // the trader moved TP1 afterwards: it doesn't matter any more
    pos.targets[0]!.price = 2390;
    const w = walkLadder(pos, [bar(1, 2399, 2400, 2396.5), bar(2, 2398, 2403.5, 2397)]);
    expect(w.fills).toEqual([]);
    expect(w.exit).toEqual({ price: 2403, at: 2, reason: "stop" });
  });

  it("lets the stop win when one bar reaches both", () => {
    const w = walkLadder(ladder(), [bar(1, 2400, 2404, 2396)]);
    expect(w.fills).toEqual([]);
    expect(w.exit?.reason).toBe("stop");
  });

  it("with one 100 % target behaves like a plain bracket", () => {
    const w = walkLadder(ladder({ targets: [{ price: 2397, qty: 1, since: 0 }] }), [
      bar(1, 2399, 2400, 2396.5),
    ]);
    expect(w.exit).toEqual({ price: 2397, at: 1, reason: "target" });
  });
});

describe("averageExit", () => {
  it("weights each close by its size", () => {
    expect(
      averageExit([
        { price: 2397, qty: 0.5 },
        { price: 2403, qty: 0.5 },
      ]),
    ).toBe(2400);
    expect(
      averageExit([
        { price: 10, qty: 3 },
        { price: 20, qty: 1 },
      ]),
    ).toBe(12.5);
  });
});
