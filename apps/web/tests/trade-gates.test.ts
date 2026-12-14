import { describe, expect, it } from "vitest";
import { MIND_QUESTIONS, mindGate, mindQuestions, mindVersion, noReason } from "@/lib/plan-mind";
import {
  ADD_QUESTIONS,
  addCheckState,
  eqChipState,
  isAveragingDown,
  minRrFor,
  newWorstCase,
  parseAddChecks,
  stopoutBuffer,
} from "@/lib/trade-gates";
import { defaultRulebook } from "@/lib/rulebook";

const yes = (): Record<string, string> => ({
  v: "2",
  ...Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "yes"])),
});

describe("WB-16 mind gate with yes/no answers (v:2)", () => {
  it("6 x Yes opens the gate", () => {
    expect(mindVersion(yes())).toBe(2);
    const gate = mindGate({ mind: yes(), mindSkip: "" });
    expect(gate).toMatchObject({ ok: true, open: [], no: [] });
  });

  it("a single No closes it and names the question", () => {
    const mind = { ...yes(), "would-take-anyway": "no" };
    const gate = mindGate({ mind, mindSkip: "" });
    expect(gate.ok).toBe(false);
    expect(gate.no).toEqual(["would-take-anyway"]);
    expect(noReason("would-take-anyway")).toBe("Would not take it without my last 3 trades");
  });

  it("a skip reason is the only way past a No", () => {
    const mind = { ...yes(), fomo: "no" };
    expect(mindGate({ mind, mindSkip: "news just printed" }).ok).toBe(true);
  });

  it("an unanswered question stays open", () => {
    const { risk: _risk, ...rest } = yes();
    void _risk;
    expect(mindGate({ mind: rest, mindSkip: "" }).open).toEqual(["risk"]);
  });

  it("free text under v:2 is not an answer", () => {
    expect(mindGate({ mind: { ...yes(), fomo: "maybe" }, mindSkip: "" }).open).toEqual(["fomo"]);
  });

  it("old free-text answers without v keep working", () => {
    const old = Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "checked"]));
    expect(mindVersion(old)).toBe(1);
    expect(mindGate({ mind: old, mindSkip: "" })).toMatchObject({ ok: true, no: [] });
  });

  it("keeps the six ids and adds the open-risk question only with open positions", () => {
    expect(mindQuestions(1).map((q) => q.id)).toEqual(MIND_QUESTIONS.map((q) => q.id));
    const withOpen = mindQuestions(1, { count: 2, sameBet: null });
    expect(withOpen.at(-1)?.id).toBe("open-risk");
    expect(withOpen).toHaveLength(7);
  });

  it("the open-risk question gates only when shown", () => {
    const base = { mind: yes(), mindSkip: "" };
    expect(mindGate(base, { openPositions: true }).open).toEqual(["open-risk"]);
    expect(mindGate(base).ok).toBe(true);
    expect(mindGate({ ...base, mind: { ...yes(), "open-risk": "no" } }).ok).toBe(false);
  });

  it("names the same bet in the open-risk question", () => {
    const q = mindQuestions(1, {
      count: 1,
      sameBet: { groupName: "Index", direction: "long", suggestPct: 0.5 },
    }).at(-1);
    expect(q?.text).toContain("Index long");
    expect(q?.text).toContain("0.5%");
  });
});

describe("WB-17 add and partial check", () => {
  const all = { thesis: true, profit: true, "worst-case": true, rr: true };
  it("has four questions", () => expect(ADD_QUESTIONS).toHaveLength(4));

  it("4 x Yes allows the add", () => {
    expect(addCheckState("add", all, false)).toMatchObject({ allowed: true, hold: false });
  });

  it("one No holds", () => {
    expect(addCheckState("add", { ...all, profit: false }, false)).toMatchObject({
      allowed: false,
      hold: true,
      no: ["profit"],
    });
  });

  it("an unanswered question is not allowed yet and not a hold", () => {
    expect(addCheckState("add", { thesis: true }, false)).toMatchObject({
      allowed: false,
      hold: false,
    });
  });

  it("a partial needs only question 1", () => {
    expect(addCheckState("partial", { thesis: true }, false).allowed).toBe(true);
    expect(addCheckState("partial", { thesis: false }, false).allowed).toBe(false);
  });

  it("averaging down is a rule break and never allowed", () => {
    expect(addCheckState("add", all, true)).toMatchObject({ allowed: false, ruleBreak: true });
    expect(isAveragingDown("long", 100, 98)).toBe(true);
    expect(isAveragingDown("long", 100, 102)).toBe(false);
    expect(isAveragingDown("short", 100, 102)).toBe(true);
    expect(isAveragingDown("short", 100, 98)).toBe(false);
  });

  it("new worst case uses the new average, the new size and the secured profit", () => {
    // long 2 @ 100, stop 95, add 1 @ 110: avg 103.33, risk (8.33 x 3) = 25 per point 1
    const w = newWorstCase({
      direction: "long",
      avgEntry: 100,
      quantity: 2,
      addPrice: 110,
      addQuantity: 1,
      stop: 95,
      perPoint: 1,
      secured: 5,
      originalRisk: 10,
    });
    expect(w.avgEntry).toBeCloseTo(103.333, 2);
    expect(w.quantity).toBe(3);
    expect(w.riskUsd).toBeCloseTo(20, 5);
    expect(w.overOriginal).toBe(true);
  });

  it("worst case is not over the original when the stop is moved up", () => {
    const w = newWorstCase({
      direction: "long",
      avgEntry: 100,
      quantity: 2,
      addPrice: 110,
      addQuantity: 1,
      stop: 103,
      perPoint: 1,
      secured: 0,
      originalRisk: 10,
    });
    expect(w.riskUsd).toBeCloseTo(1, 5);
    expect(w.overOriginal).toBe(false);
  });

  it("min R:R follows the instrument", () => {
    const rb = defaultRulebook();
    expect(minRrFor(rb, "BTCUSDT")).toBe(2);
    expect(minRrFor(rb, "NQ")).toBeNull();
    expect(minRrFor(rb, "XAUUSD")).toBeNull();
  });

  it("parses the stored log defensively", () => {
    expect(parseAddChecks("not json")).toEqual([]);
    expect(
      parseAddChecks(
        JSON.stringify([
          { at: "2026-10-12T10:00:00.000Z", kind: "add", answers: { thesis: true }, allowed: true },
          { bogus: 1 },
        ]),
      ),
    ).toHaveLength(1);
  });
});

describe("WB-18 stop-out buffer", () => {
  const closedAt = "2026-10-12T13:10:00.000Z";
  const at = (min: number) => Date.parse(closedAt) + min * 60_000;
  const loss = { status: "loss", closedAt, key: "es-1" };

  it("shows minutes ago and minutes left for a loss with another position open", () => {
    expect(stopoutBuffer(at(6), loss, 15, 1)).toEqual({ active: true, ago: 6, left: 9 });
  });

  it("is gone after the buffer", () => {
    expect(stopoutBuffer(at(15), loss, 15, 1).active).toBe(false);
    expect(stopoutBuffer(at(40), loss, 15, 1).active).toBe(false);
  });

  it("needs a loss and another open position", () => {
    expect(stopoutBuffer(at(3), { ...loss, status: "win" }, 15, 1).active).toBe(false);
    expect(stopoutBuffer(at(3), loss, 15, 0).active).toBe(false);
    expect(stopoutBuffer(at(3), null, 15, 1).active).toBe(false);
  });

  it("rounds the minutes left up so it never shows 0 while active", () => {
    expect(stopoutBuffer(at(14.5), loss, 15, 1)).toMatchObject({ active: true, left: 1 });
  });
});

describe("WB-19 equilibrium chip", () => {
  const range = { high: 70000, low: 60000 };
  const base = { enabled: true, dismissed: false, band: [45, 55] as [number, number] };

  it("shows at 65 100 of a 60 000 to 70 000 range", () => {
    expect(eqChipState({ ...base, ...range, price: 65100 })).toMatchObject({ show: true });
  });

  it("is off by default and without a range", () => {
    expect(eqChipState({ ...base, ...range, price: 65100, enabled: false }).show).toBe(false);
    expect(eqChipState({ ...base, high: null, low: null, price: 65100 }).show).toBe(false);
  });

  it("stays quiet outside the band, on a reversed range and after dismiss", () => {
    expect(eqChipState({ ...base, ...range, price: 62000 }).show).toBe(false);
    expect(eqChipState({ ...base, ...range, price: 68000 }).show).toBe(false);
    expect(eqChipState({ ...base, high: 60000, low: 70000, price: 65100 }).show).toBe(false);
    expect(eqChipState({ ...base, ...range, price: 65100, dismissed: true }).show).toBe(false);
  });

  it("names the midpoint of the range as the level", () => {
    expect(eqChipState({ ...base, ...range, price: 65100 }).level).toBe(65000);
  });
});
