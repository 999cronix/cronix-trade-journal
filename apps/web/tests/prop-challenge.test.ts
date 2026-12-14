import { describe, expect, it } from "vitest";
import { monteCarlo, runChallenge, type Challenge } from "../src/lib/prop-challenge";

const c: Challenge = { target: 3000, maxDrawdown: 2000, trailing: false, dailyLoss: 1000 };
const day = (d: number) => `2026-01-${String(d).padStart(2, "0")}`;

describe("runChallenge", () => {
  it("passes at the target and reports after how many trades", () => {
    const r = runChallenge(
      [
        { pnl: 1000, day: day(1) },
        { pnl: 1500, day: day(2) },
        { pnl: 600, day: day(3) },
        { pnl: 5000, day: day(4) },
      ],
      50_000,
      c,
    );
    expect(r).toMatchObject({ status: "passed", after: 3 });
  });

  it("fails on the daily loss before the drawdown", () => {
    const r = runChallenge(
      [
        { pnl: -600, day: day(1) },
        { pnl: -500, day: day(1) },
      ],
      50_000,
      c,
    );
    expect(r).toMatchObject({ status: "failed", after: 2, worstDay: -1100 });
  });

  it("measures a trailing drawdown from the highest balance", () => {
    const trades = [
      { pnl: 2500, day: day(1) },
      { pnl: -1100, day: day(2) },
      { pnl: -900, day: day(3) },
    ];
    expect(runChallenge(trades, 50_000, { ...c, dailyLoss: null }).status).toBe("running");
    expect(runChallenge(trades, 50_000, { ...c, dailyLoss: null, trailing: true })).toMatchObject({
      status: "failed",
      after: 3,
    });
  });
});

describe("monteCarlo", () => {
  it("is reproducible and orders its percentiles", () => {
    const pnls = [300, -150, 450, -150, -150, 600];
    const a = monteCarlo(pnls, { start: 50_000, horizon: 50, runs: 500 });
    expect(a).toEqual(monteCarlo(pnls, { start: 50_000, horizon: 50, runs: 500 }));
    expect(a.p5).toBeLessThanOrEqual(a.p50);
    expect(a.p50).toBeLessThanOrEqual(a.p95);
    expect(a.passProb).toBeNull();
  });

  it("gives pass and fail odds for a challenge", () => {
    const winner = monteCarlo([500, -100], { start: 50_000, horizon: 100, challenge: c });
    expect(winner.passProb).toBeGreaterThan(0.99);
    const loser = monteCarlo([100, -500], { start: 50_000, horizon: 100, challenge: c });
    expect(loser.failProb).toBeGreaterThan(0.99);
  });
});
