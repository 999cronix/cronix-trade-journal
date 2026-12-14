import { describe, expect, it } from "vitest";
import { checkBreaker, parseLimits, type DayTrade } from "../src/lib/circuit-breaker";

const t = (minute: number, netPnl: number): DayTrade => ({
  status: netPnl > 0 ? "win" : netPnl < 0 ? "loss" : "breakeven",
  netPnl,
  closedAt: `2026-09-24T13:${String(minute).padStart(2, "0")}:00.000Z`,
});
const limits = { streak: 3, maxTrades: null, dailyLoss: null };

describe("checkBreaker", () => {
  it("trips on the running streak from the latest trade, in either direction", () => {
    expect(checkBreaker([t(1, 50), t(2, -10), t(3, -10), t(4, -10)], limits).alerts[0]!.kind).toBe(
      "streak-loss",
    );
    expect(checkBreaker([t(1, 5), t(2, 5), t(3, 5)], limits).alerts[0]!.kind).toBe("streak-win");
    // a breakeven ends the streak; order comes from the closing time, not the input order
    expect(checkBreaker([t(4, -1), t(1, -1), t(2, -1), t(3, 0)], limits).streak).toEqual({
      kind: "loss",
      count: 1,
    });
  });

  it("trips on the daily loss limit and the trade count (open trades count too)", () => {
    const r = checkBreaker([t(1, -300), t(2, 100), { status: "open", netPnl: 0, closedAt: null }], {
      streak: 3,
      maxTrades: 3,
      dailyLoss: 200,
    });
    expect(r.netPnl).toBe(-200);
    expect(r.alerts.map((a) => a.kind)).toEqual(["daily-loss", "max-trades"]);
  });

  it("stays quiet on a normal day", () => {
    expect(checkBreaker([t(1, 50), t(2, -20)], limits).alerts).toEqual([]);
  });
});

describe("parseLimits", () => {
  it("accepts sane limits only", () => {
    expect(parseLimits({ streak: 3, maxTrades: 3, dailyLoss: null })).toEqual({
      streak: 3,
      maxTrades: 3,
      dailyLoss: null,
    });
    expect(parseLimits({ streak: 1, maxTrades: 3, dailyLoss: null })).toBeNull();
    expect(parseLimits({ streak: 3, maxTrades: -1, dailyLoss: null })).toBeNull();
  });
});
