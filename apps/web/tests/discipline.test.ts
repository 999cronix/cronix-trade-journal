import { describe, expect, it } from "vitest";
import type { AnnotatedTrade } from "@cronix/journal-core";
import { disciplineReport } from "../src/lib/discipline";

const trade = (i: number, netPnl: number, mistakes: string[] = []): AnnotatedTrade => ({
  key: `t${i}`,
  accountId: "a",
  symbol: "NQ",
  direction: "long",
  status: netPnl > 0 ? "win" : "loss",
  openedAt: `2026-09-2${i}T13:00:00.000Z`,
  closedAt: `2026-09-2${i}T14:00:00.000Z`,
  quantity: 1,
  openQuantity: 0,
  avgEntry: 100,
  avgExit: 100,
  grossPnl: netPnl,
  fees: 0,
  netPnl,
  executionCount: 2,
  executionIds: [],
  exits: [],
  annotations: { mistakes },
});

describe("disciplineReport", () => {
  it("compares followed with broken plans and splits each by result", () => {
    const r = disciplineReport([
      { trade: trade(1, 100), followed: true, emotion: "Calm" },
      { trade: trade(2, -50), followed: true, emotion: "Calm" },
      { trade: trade(3, 80, ["moved stop"]), followed: false, emotion: "FOMO" },
      { trade: trade(4, -200, ["moved stop", "chased"]), followed: false, emotion: "FOMO" },
      { trade: trade(5, 10), followed: null, emotion: null },
    ]);
    expect(r).toMatchObject({ judged: 4, unjudged: 1, followedRate: 0.5 });
    expect(r.followed).toMatchObject({ trades: 2, netPnl: 50 });
    expect(r.broken).toMatchObject({ trades: 2, netPnl: -120 });
    // broke the plan and got paid: the cell to watch
    expect(r.matrix.brokenWin).toEqual({ trades: 1, netPnl: 80 });
    expect(r.brokenMistakes[0]).toEqual({ mistake: "moved stop", count: 2 });
    expect(r.emotions.map((e) => [e.emotion, e.trades])).toEqual([
      ["Calm", 2],
      ["FOMO", 2],
    ]);
  });

  it("has an honest empty state", () => {
    expect(disciplineReport([])).toMatchObject({ judged: 0, followedRate: null });
  });
});
