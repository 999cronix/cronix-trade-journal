import { describe, it, expect } from "vitest";
import {
  FIB_DEFAULT,
  FIB_LEVEL_CHOICES,
  fibWrongWay,
  filterSortTrades,
  parseFibLevels,
  realityCheck,
  sessionCsv,
  tooManyIndicators,
  undoApplies,
} from "@/lib/backtest-practice";

describe("indicator focus limit (WB-41)", () => {
  it("warns from the third active layer, not before", () => {
    expect(tooManyIndicators(2)).toBe(false);
    expect(tooManyIndicators(3)).toBe(true);
  });
});

describe("fib level set (WB-36)", () => {
  it("offers .382, .5 and .886 on top of the default set", () => {
    expect(FIB_LEVEL_CHOICES).toEqual([0, 0.382, 0.5, 0.618, 0.658, 0.706, 0.786, 0.886, 1]);
  });
  it("falls back to the default for broken data and always keeps 0 and 1", () => {
    expect(parseFibLevels("not json")).toEqual(FIB_DEFAULT);
    expect(parseFibLevels(JSON.stringify([0.5, 0.886]))).toEqual([0, 0.5, 0.886, 1]);
    expect(parseFibLevels(JSON.stringify([0.5, 0.123, "x"]))).toEqual([0, 0.5, 1]);
  });
  it("flags a long fib that starts at the high", () => {
    // first click = start of the move, second click = its end
    expect(fibWrongWay("LONG", 58_000, 66_000)).toBe(false);
    expect(fibWrongWay("LONG", 66_000, 58_000)).toBe(true);
    expect(fibWrongWay("SHORT", 66_000, 58_000)).toBe(false);
    expect(fibWrongWay("SHORT", 58_000, 66_000)).toBe(true);
  });
});

const trade = (r: number, maeR: number, commission = 2) => ({
  id: "x",
  r,
  maeR,
  commission,
  pnl: r * 100,
  exitAt: 0,
  entryAt: 0,
  notes: "",
  emotion: null as string | null,
  followedPlan: null as boolean | null,
  playbookId: null as string | null,
  direction: "LONG",
});

describe("reality check (B-114)", () => {
  it("shows the small-sample note under 30 trades and drops it from 30", () => {
    const few = realityCheck(Array.from({ length: 12 }, () => trade(1, 0.5)));
    expect(few.some((l) => l.includes("12 Trades") && l.includes("unter 30"))).toBe(true);
    const many = realityCheck(Array.from({ length: 30 }, () => trade(1, 0.5)));
    expect(many.some((l) => l.includes("unter 30"))).toBe(false);
  });
  it("reports how deep the winners drew down", () => {
    const lines = realityCheck([trade(2, 0.7), trade(1, 0.2), trade(-1, 1)]);
    expect(lines.some((l) => l.includes("-0.7R"))).toBe(true);
  });
  it("says the result is gross when no fees were charged", () => {
    expect(realityCheck([trade(1, 0.2, 0)]).some((l) => l.includes("Brutto"))).toBe(true);
    expect(realityCheck([trade(1, 0.2, 2)]).some((l) => l.includes("Brutto"))).toBe(false);
  });
  it("always carries the hindsight reminder", () => {
    expect(realityCheck([]).some((l) => l.includes("Hindsight"))).toBe(true);
  });
});

describe("trade list filter and sort (BT-23)", () => {
  const t1 = { ...trade(2, 0.1), id: "a", exitAt: 1, emotion: "Calm", followedPlan: true };
  const t2 = { ...trade(-1, 0.9), id: "b", exitAt: 2, emotion: "FOMO", followedPlan: false };
  const t3 = { ...trade(0.5, 0.3), id: "c", exitAt: 3, playbookId: "pb1" };
  it("sorts newest first by default and by R on request", () => {
    expect(filterSortTrades([t1, t2, t3], {}).map((t) => t.id)).toEqual(["c", "b", "a"]);
    expect(filterSortTrades([t1, t2, t3], { sort: "r", dir: "desc" }).map((t) => t.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });
  it("filters by result, emotion, plan and setup", () => {
    expect(filterSortTrades([t1, t2, t3], { result: "loss" }).map((t) => t.id)).toEqual(["b"]);
    expect(filterSortTrades([t1, t2, t3], { emotion: "Calm" }).map((t) => t.id)).toEqual(["a"]);
    expect(filterSortTrades([t1, t2, t3], { plan: "no" }).map((t) => t.id)).toEqual(["b"]);
    expect(filterSortTrades([t1, t2, t3], { playbookId: "pb1" }).map((t) => t.id)).toEqual(["c"]);
  });
});

describe("session export (BT-83)", () => {
  it("writes a header and quotes fields that contain a comma or quote", () => {
    const csv = sessionCsv([{ ...trade(1, 0.2), notes: 'a, "b"' }]);
    const [head, row] = csv.split("\n");
    expect(head).toContain("r");
    expect(row).toContain('"a, ""b"""');
  });
});

describe("undo after a close (K1)", () => {
  it("applies only at the same replay head and with nothing open", () => {
    expect(undoApplies(1000, 1000, false)).toBe(true);
    expect(undoApplies(1000, 1060, false)).toBe(false); // the replay moved
    expect(undoApplies(1000, 1000, true)).toBe(false); // a new order or position is open
    expect(undoApplies(null, 1000, false)).toBe(false);
  });
});
