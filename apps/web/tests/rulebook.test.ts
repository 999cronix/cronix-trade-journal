import { describe, expect, it } from "vitest";
import {
  applyCapChange,
  bigWeekState,
  contingencyRule,
  defaultRulebook,
  drawdownState,
  evaluateRaise,
  groupOf,
  lifeFitHint,
  limitIntoDisplacementWarning,
  lossAfter,
  lossSeries,
  openRiskSummary,
  raiseHint,
  riskCheck,
  sanitizeRulebook,
  sizeWindow,
  splitRiskPct,
  tradeRiskUsd,
  type WindowTrade,
} from "../src/lib/rulebook";

const rb = () => defaultRulebook();

describe("defaults and sanitizing (TEIL-4.0)", () => {
  it("starts with Felix' decisions", () => {
    const d = rb();
    expect(d).toMatchObject({
      v: 1,
      maxRiskPct: 1,
      learning: false,
      learningRiskPct: 0.5,
      reducedRiskPct: 0.5,
      mode: "block",
      streak: 3,
      maxTrades: 3,
      dailyLoss: null,
      cutPct: 50,
      windowTrades: 2,
      bigWeekR: null,
      bigWeekSizePct: 50,
      maxOpenRiskPct: 5,
      maxPositions: 3,
      groupRiskPct: null,
      stopoutBufferMin: 15,
      eqChip: false,
      eventDay: { sizeFactor: 0.5, noAnnouncementCandle: true },
      sampleMin: 50,
    });
    expect(d.groups.map((g) => g.name)).toEqual(["Crypto", "Indices", "Gold"]);
    expect(d.contingencies).toHaveLength(3);
    expect(d.contingencies.every((c) => c.rule === "")).toBe(true);
    expect(d.minRr).toEqual({ crypto: 2, futures: null, gold: null });
  });

  it("takes streak, max trades and daily loss from the old breaker limits", () => {
    const d = defaultRulebook({ streak: 4, maxTrades: 5, dailyLoss: 250 });
    expect([d.streak, d.maxTrades, d.dailyLoss]).toEqual([4, 5, 250]);
  });

  it("rejects out-of-range values and keeps the base for them", () => {
    const r = sanitizeRulebook({ maxRiskPct: 7, mode: "warn", streak: 1 }, rb());
    expect(r.errors.length).toBe(2);
    expect(r.value.maxRiskPct).toBe(1);
    expect(r.value.mode).toBe("warn");
  });

  it("accepts partial updates and drops unknown keys", () => {
    const r = sanitizeRulebook({ maxDrawdownPct: 10, drawdownReaction: "stop", nope: 1 }, rb());
    expect(r.errors).toEqual([]);
    expect(r.value.maxDrawdownPct).toBe(10);
    expect("nope" in r.value).toBe(false);
  });

  it("validates life fit and the note length", () => {
    const ok = sanitizeRulebook(
      { lifeFit: { screenHours: 2.5, allowedTfs: ["1m-15m", "1h-4h"], noTradeNote: "NY only" } },
      rb(),
    );
    expect(ok.errors).toEqual([]);
    expect(ok.value.lifeFit.allowedTfs).toEqual(["1m-15m", "1h-4h"]);
    const bad = sanitizeRulebook(
      { lifeFit: { screenHours: 30, allowedTfs: ["5s"], noTradeNote: "x".repeat(161) } },
      rb(),
    );
    expect(bad.errors.length).toBeGreaterThan(0);
  });

  it("rejects an over-long contingency rule", () => {
    const r = sanitizeRulebook({ contingencies: [{ prompt: "p", rule: "x".repeat(501) }] }, rb());
    expect(r.errors.length).toBe(1);
  });
});

describe("WB-01 risk cap", () => {
  it("blocks 1.5% against a 1% cap and an override text lifts the block", () => {
    const over = riskCheck(rb(), { riskPct: 1.5 });
    expect(over.level).toBe("over");
    expect(over.blocked).toBe(true);
    expect(over.message).toBe("Risk 1.5% is above your 1% cap");
    const lifted = riskCheck(rb(), { riskPct: 1.5, override: "Reason" });
    expect(lifted.blocked).toBe(false);
    expect(lifted.overridden).toBe(true);
  });

  it("stays quiet at 0.8%", () => {
    const r = riskCheck(rb(), { riskPct: 0.8 });
    expect(r.level).toBe("ok");
    expect(r.message).toBe("");
  });

  it("learning mode warns at 0.8% against 0.5%", () => {
    const r = riskCheck({ ...rb(), learning: true }, { riskPct: 0.8 });
    expect(r.level).toBe("over");
    expect(r.capPct).toBe(0.5);
  });

  it("warn mode never blocks", () => {
    const r = riskCheck({ ...rb(), mode: "warn" }, { riskPct: 2 });
    expect(r.level).toBe("over");
    expect(r.blocked).toBe(false);
  });

  it("goes yellow above the reduced risk on a mixed day, and halves it on event days", () => {
    expect(riskCheck(rb(), { riskPct: 0.8, mixedToday: true }).level).toBe("caution");
    expect(riskCheck(rb(), { riskPct: 0.4, mixedToday: true }).level).toBe("ok");
    const event = riskCheck(rb(), { riskPct: 0.3, eventDay: true });
    expect(event.level).toBe("caution");
    expect(event.softPct).toBe(0.25);
  });

  it("does not judge a plan without a known risk", () => {
    expect(riskCheck(rb(), { riskPct: null }).level).toBe("ok");
  });

  it("computes the loss after n trades: 7 at 1% = 6.8%", () => {
    expect(lossAfter(1, 7)).toBeCloseTo(6.79, 2);
    const s = lossSeries(rb());
    expect(s.seven).toBe(6.8);
    expect(s.ten).toBe(9.6);
    expect(s.red).toBe(false);
    expect(lossSeries({ ...rb(), maxDrawdownPct: 5 }).red).toBe(true);
  });

  it("shows the life-fit survival hint only above 1%", () => {
    expect(lifeFitHint(rb())).toBeNull();
    expect(lifeFitHint({ ...rb(), maxRiskPct: 1.5 })).toContain("0.5% to 1.0% per trade maximum");
  });
});

describe("WB-02 risk increase gate", () => {
  const stats = { months: 4, netPnl: 900, documented: 31, equity: 21000, initialBalance: 20000 };
  it("is red with 4 of 6 months and 31/50 documented trades", () => {
    const gate = { ...rb().raiseGate, on: true };
    const r = evaluateRaise({ ...rb(), raiseGate: gate }, stats, 1);
    expect(r.red).toBe(true);
    expect(r.message).toBe("4 of 6 months of data. 31/50 documented trades. Stay at 1%?");
  });

  it("ignores the documented count while the gate is off, but not the months", () => {
    expect(evaluateRaise(rb(), { ...stats, months: 7 }, 1).red).toBe(false);
    expect(evaluateRaise(rb(), stats, 1).red).toBe(true);
  });

  it("is red at a net loss and adds the deposit hint below the start balance", () => {
    const r = evaluateRaise(rb(), { ...stats, months: 8, netPnl: -5, equity: 19000 }, 1);
    expect(r.red).toBe(true);
    expect(r.notes.join(" ")).toContain("Account is below start balance: no new deposits");
  });

  it("hints in the plan only with the gate on and above the base risk", () => {
    const on = { ...rb(), raiseGate: { ...rb().raiseGate, on: true, baseRiskPct: 1 } };
    expect(raiseHint(on, 1.5)).not.toBeNull();
    expect(raiseHint(on, 1)).toBeNull();
    expect(raiseHint(rb(), 3)).toBeNull();
  });

  it("logs a cap change with its reason", () => {
    const next = applyCapChange(rb(), 2, "Six months green", "2026-11-22");
    expect(next.maxRiskPct).toBe(2);
    expect(next.riskCapHistory).toEqual([
      { date: "2026-11-22", from: 1, to: 2, reason: "Six months green" },
    ]);
  });
});

describe("WB-03 drawdown line", () => {
  const limit = { ...rb(), maxDrawdownPct: 10, drawdownReaction: "stop and review" };
  it("shows 95% of the line at 9.5% drawdown", () => {
    const r = drawdownState(limit, 21000, 19000);
    expect(r.ddPct).toBeCloseTo(9.52, 2);
    expect(r.level).toBe("yellow");
    expect(r.message).toBe("95% of your drawdown line. Your reaction: stop and review.");
  });
  it("turns red at 100% and stays silent below 70% or without a value", () => {
    expect(drawdownState(limit, 20000, 18000).level).toBe("red");
    expect(drawdownState(limit, 20000, 19000).level).toBe("ok");
    expect(drawdownState(rb(), 20000, 10000).level).toBe("none");
  });
});

const pos = (symbol: string, direction: "long" | "short", riskUsd: number | null) => ({
  symbol,
  direction,
  riskUsd,
});

describe("WB-04 open risk and correlation", () => {
  const cfg = { ...rb(), groupRiskPct: 1 };
  it("maps symbols to groups", () => {
    expect(groupOf(cfg, "BTCUSDT")?.name).toBe("Crypto");
    expect(groupOf(cfg, "ETH/USDT")?.name).toBe("Crypto");
    expect(groupOf(cfg, "NQ")?.name).toBe("Indices");
    expect(groupOf(cfg, "XAUUSD")?.name).toBe("Gold");
    expect(groupOf(cfg, "AAPL")).toBeNull();
  });

  it("adds two crypto longs to 1.0% and warns on a third above the group cap", () => {
    const open = [pos("BTCUSDT", "long", 100), pos("ETHUSDT", "long", 100)];
    const now = openRiskSummary(cfg, open, 20000);
    expect(now.totalPct).toBe(1);
    expect(now.groups).toEqual([
      expect.objectContaining({ name: "Crypto", direction: "long", riskPct: 1, count: 2 }),
    ]);
    const next = openRiskSummary(cfg, open, 20000, pos("SOLUSDT", "long", 100));
    expect(next.warnings).toContain("Crypto long group would be 1.5% (cap 1%)");
    expect(next.sameBet).toMatchObject({ groupName: "Crypto", direction: "long" });
  });

  it("warns above the total cap and at the position limit", () => {
    const tight = { ...rb(), maxOpenRiskPct: 1.2, maxPositions: 2 };
    const open = [pos("NQ", "long", 100), pos("XAUUSD", "long", 100)];
    const r = openRiskSummary(tight, open, 20000, pos("BTCUSDT", "long", 100));
    expect(r.warnings.join("|")).toContain("Open risk would be 1.5% (cap 1.2%)");
    expect(r.warnings.join("|")).toContain("2 positions open (max 2)");
  });

  it("gives no group warning when the limit is empty", () => {
    const open = [pos("BTCUSDT", "long", 100), pos("ETHUSDT", "long", 100)];
    const r = openRiskSummary(rb(), open, 20000, pos("SOLUSDT", "long", 100));
    expect(r.warnings.some((w) => w.includes("group"))).toBe(false);
  });

  it("keeps opposite directions apart and reports positions without a stop as unknown", () => {
    const r = openRiskSummary(
      rb(),
      [pos("BTCUSDT", "short", 100), pos("ETHUSDT", "long", null)],
      20000,
    );
    expect(r.groups.map((g) => `${g.name} ${g.direction}`)).toEqual(["Crypto short"]);
    expect(r.unknown).toBe(1);
    expect(r.totalPct).toBe(0.5);
  });

  it("does not split risk against an opposite direction", () => {
    const r = openRiskSummary(
      rb(),
      [pos("BTCUSDT", "long", 100)],
      20000,
      pos("ETHUSDT", "short", 100),
    );
    expect(r.sameBet).toBeNull();
  });
});

describe("B-118 correlation split and displacement limit", () => {
  it("proposes half the cap for the second same-direction crypto plan", () => {
    expect(splitRiskPct(rb())).toBe(0.5);
    expect(splitRiskPct({ ...rb(), maxRiskPct: 0.8 })).toBe(0.4);
  });
  it("warns on a limit long into a displacement", () => {
    expect(limitIntoDisplacementWarning("limit", "displacement_down", "long")).toContain(
      "Do not place blind limit longs",
    );
    expect(limitIntoDisplacementWarning("limit", "markdown", "long")).not.toBeNull();
    expect(limitIntoDisplacementWarning("market", "markdown", "long")).toBeNull();
    expect(limitIntoDisplacementWarning("limit", "range", "long")).toBeNull();
    expect(limitIntoDisplacementWarning("limit", "markdown", "short")).toBeNull();
  });
});

describe("tradeRiskUsd", () => {
  it("is distance x quantity x point value, unknown without a stop or point value", () => {
    expect(tradeRiskUsd({ avgEntry: 100, stopLoss: 98, quantity: 3 }, 5)).toBe(30);
    expect(tradeRiskUsd({ avgEntry: 100, stopLoss: null, quantity: 3 }, 5)).toBeNull();
    expect(tradeRiskUsd({ avgEntry: 100, stopLoss: 98, quantity: 3 }, null)).toBeNull();
  });
});

describe("WB-05 size-reduction window", () => {
  const day = "2026-11-20T00:00:00.000Z";
  const t = (
    h: number,
    m: number,
    status: string,
    riskUsd: number | null,
    open = false,
  ): WindowTrade => ({
    status: open ? "open" : status,
    netPnl: status === "win" ? 50 : -50,
    openedAt: `2026-11-20T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`,
    closedAt: open
      ? null
      : `2026-11-20T${String(h).padStart(2, "0")}:${String(m + 5).padStart(2, "0")}:00.000Z`,
    riskUsd,
  });
  const before = Array.from({ length: 10 }, (_, i) => ({
    ...t(8, i, "win", 100),
    openedAt: `2026-11-19T10:0${i}:00.000Z`,
    closedAt: `2026-11-19T10:1${i}:00.000Z`,
  }));
  const losses = [t(11, 10, "loss", 100), t(11, 20, "loss", 100), t(11, 30, "loss", 100)];

  it("shows '2 trades left' after three losses", () => {
    const w = sizeWindow(rb(), [...before, ...losses], day);
    expect(w.active).toBe(true);
    expect(w.left).toBe(2);
    expect(w.kind).toBe("loss");
    expect(w.message).toBe("Half-size window: 2 trades left");
    expect(w.reference).toBe(100);
    expect(w.allowed).toBeCloseTo(55, 5);
    expect(w.warnings).toEqual([]);
  });

  it("warns on a full-size trade inside the window", () => {
    const w = sizeWindow(rb(), [...before, ...losses, t(11, 50, "win", 95, true)], day);
    expect(w.left).toBe(1);
    expect(w.warnings).toEqual(["Risk $95 > $55 allowed (trade 1 of 2 at half size)"]);
  });

  it("stays quiet for a trade at half size and ends after two trades", () => {
    const half = sizeWindow(rb(), [...before, ...losses, t(11, 50, "win", 50, true)], day);
    expect(half.warnings).toEqual([]);
    const done = sizeWindow(
      rb(),
      [...before, ...losses, t(11, 50, "win", 50), t(12, 10, "win", 50, true)],
      day,
    );
    expect(done.active).toBe(false);
  });

  it("needs a streak that closed today", () => {
    const old = losses.map((x) => ({
      ...x,
      openedAt: x.openedAt.replace("11-20", "11-18"),
      closedAt: x.closedAt!.replace("11-20", "11-18"),
    }));
    expect(sizeWindow(rb(), [...before, ...old], day).active).toBe(false);
  });

  it("also triggers after a winning streak", () => {
    const wins = [t(11, 10, "win", 100), t(11, 20, "win", 100), t(11, 30, "win", 100)];
    expect(sizeWindow(rb(), [...before, ...wins], day).kind).toBe("win");
  });

  it("without a reference size there is no per-trade warning", () => {
    const blind = losses.map((x) => ({ ...x, riskUsd: null }));
    const w = sizeWindow(rb(), [...blind, t(11, 50, "win", 95, true)], day);
    expect(w.reference).toBeNull();
    expect(w.warnings).toEqual([]);
  });
});

describe("WB-05 big week", () => {
  const days = [
    { day: "2026-11-16", r: 2 },
    { day: "2026-11-17", r: 3.5 },
  ];
  it("shows nothing without bigWeekR", () => {
    expect(bigWeekState(rb(), days, "2026-11-17")).toBeNull();
  });
  it("shows the reduced size for two days after the threshold is crossed", () => {
    const cfg = { ...rb(), bigWeekR: 5 };
    expect(bigWeekState(cfg, days, "2026-11-17")).toBe("Big week: next 2 days at 50% size");
    expect(bigWeekState(cfg, days, "2026-11-19")).toBe("Big week: next 2 days at 50% size");
    expect(bigWeekState(cfg, days, "2026-11-20")).toBeNull();
    expect(bigWeekState(cfg, [{ day: "2026-11-16", r: 1 }], "2026-11-17")).toBeNull();
  });
});

describe("WB-06 if-then rules", () => {
  it("returns the written rule for each trigger and nothing for an empty one", () => {
    const cfg = rb();
    expect(contingencyRule(cfg, "streakLoss")).toBeNull();
    cfg.contingencies[1]!.rule = "I close the charts for 30 min and review in the journal.";
    expect(contingencyRule(cfg, "streakLoss")).toBe(
      "I close the charts for 30 min and review in the journal.",
    );
    expect(contingencyRule(cfg, "weekGain")).toBeNull();
    expect(contingencyRule(cfg, "correlated")).toBeNull();
  });
});

describe("groupOf with odd stored symbols", () => {
  it("never throws and treats roots as plain text", async () => {
    const { defaultRulebook, groupOf, sanitizeRulebook } = await import("../src/lib/rulebook");
    const rb = {
      ...defaultRulebook(),
      groups: [{ id: "x", name: "X", symbols: ["*", "(", "NQ"] }],
    };
    expect(() => groupOf(rb, "ES")).not.toThrow();
    expect(groupOf(rb, "NQZ6")?.id).toBe("x");
    expect(groupOf(rb, "NQAB")).toBeNull();
    expect(
      sanitizeRulebook({ groups: [{ id: "y", name: "Y", symbols: ["*"] }] }, defaultRulebook())
        .errors.length,
    ).toBeGreaterThan(0);
  });
});
