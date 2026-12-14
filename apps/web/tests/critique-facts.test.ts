import { describe, expect, it } from "vitest";
import { critiqueFacts, type CritiqueInput } from "../src/lib/critique-facts";

const input: CritiqueInput = {
  trade: {
    symbol: "USTEC",
    direction: "long",
    status: "win",
    netPnl: 87.2,
    grossPnl: 87.2,
    fees: 0,
    avgEntry: 30512.2,
    avgExit: 30566.7,
    quantity: 1.6,
    realizedR: null,
    stopLoss: 30480,
    profitTarget: null,
    rating: 4,
    tags: ["judas"],
    mistakes: [],
    notes: "Inside 1h FVG",
    followedPlan: false,
    emotion: "FOMO",
  },
  fills: [{ executedAt: "2026-09-22T13:31:02.000Z", side: "buy", quantity: 1.6, price: 30512.2 }],
  plan: {
    thesis: "Sweep of Asia low",
    entry: 30500,
    stop: 30480,
    target: 30560,
    size: 1,
    riskAmount: 40,
    scenarios: [{ if: "news spike", then: "cancel" }],
    invalidation: "15m close below 30470",
    management: "",
    emotion: "Calm",
    checked: ["x"],
  },
  rules: ["Risk 0.5% per trade.", "Never move the stop further away."],
  playbook: { name: "Silver Bullet", rules: ["Only 10–11 NY"] },
  signals: ["plan-broken-win", "entry-worse"],
  ownRecord: [
    'Setup "Silver Bullet": 12 trades, win rate 50%, net 80.00 (under 20 trades: tracking, not proven)',
  ],
};

describe("critiqueFacts", () => {
  it("tags every rule and computes the plan-vs-actual gap for the model", () => {
    const facts = critiqueFacts(input);
    expect(facts).toContain("[R2] Never move the stop further away.");
    expect(facts).toContain("[P1] Only 10–11 NY");
    expect(facts).toContain("[Signals] detected by the journal: plan-broken-win (");
    expect(facts).toContain(
      'YOUR RECORD (all closed trades in the journal):\nSetup "Silver Bullet": 12 trades',
    );
    // bought 12.2 points worse and 0.6 larger than planned; 87.2 on 40 planned risk = 2.18R
    expect(facts).toContain("entry slippage 12.20 points");
    expect(facts).toContain("size difference 0.60");
    expect(facts).toContain("R on planned risk 2.18");
    expect(facts).toContain("Plan followed (trader's verdict): no | state of mind: FOMO");
  });

  it("carries the market around the trade", () => {
    const market =
      "[Market] phase (journal): Trend down, Low vol, Sep, Fri | his read: Range | week: NFP";
    expect(critiqueFacts({ ...input, market })).toContain(market);
  });

  it("says so when no plan was written", () => {
    expect(critiqueFacts({ ...input, plan: null })).toContain(
      "[Plan] none was written for this trade.",
    );
  });
});
