import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  activeRules,
  evaluateMarketRules,
  hintLine,
  marketRulesBlock,
  observationLabel,
  stateLabel,
  STATE_LISTS,
  stripLine,
  symbolGroups,
  validateMarketRules,
  type MarketRule,
  type PlanTarget,
} from "../src/lib/market-rules";

const file = JSON.parse(readFileSync(join(__dirname, "../knowledge/market-rules.json"), "utf8"));
const checked = validateMarketRules(file);
if (!checked.ok) throw new Error(checked.errors.join("\n"));
const RULES = checked.rules;
const approvedAll = Object.fromEntries(RULES.map((r) => [r.id, "approved" as const]));

const plan = (
  symbol: string,
  direction: "long" | "short",
  horizon: "daily" | "weekly" = "daily",
): PlanTarget => ({ symbol, direction, horizon });
const hit = (id: string, states: Record<string, string>, p: PlanTarget) =>
  evaluateMarketRules(RULES, { states, status: approvedAll }, p).find((h) => h.ruleId === id);

/** One positive and one negative case per rule: the same state, a plan the rule does not name. */
const CASES: {
  id: string;
  states: Record<string, string>;
  yes: [PlanTarget, string];
  no: PlanTarget;
}[] = [
  {
    id: "MR-01",
    states: { "USDT.D": "at_support" },
    yes: [plan("BTCUSDT", "long"), "headwind"],
    no: plan("NQ", "long"),
  },
  {
    id: "MR-02",
    states: { "USDT.D": "rejected_at_high" },
    yes: [plan("SOLUSDT", "long"), "tailwind"],
    no: plan("XAUUSD", "long"),
  },
  {
    id: "MR-03",
    states: { "USDT.D": "double_bottom_at_range_low" },
    yes: [plan("ETHUSDT", "short"), "tailwind"],
    no: plan("ES1!", "short"),
  },
  {
    id: "MR-04",
    states: { "USDT.D": "rising" },
    yes: [plan("TAO", "long"), "headwind"],
    no: plan("MNQ1!", "long"),
  },
  {
    id: "MR-05",
    states: { OTHERS: "below_key_level" },
    yes: [plan("TAO", "long"), "headwind"],
    no: plan("BTCUSDT", "long"),
  },
  {
    id: "MR-06",
    states: { OTHERS: "at_equilibrium" },
    yes: [plan("SUI", "long"), "headwind"],
    no: plan("SUI", "short"),
  },
  {
    id: "MR-07",
    states: { BTC: "no_local_structure_yet" },
    yes: [plan("DOGE", "long"), "headwind"],
    no: plan("ETHUSDT", "long"),
  },
  {
    id: "MR-08",
    states: { BTC: "retracing_to_lower_level" },
    yes: [plan("XRP", "long"), "headwind"],
    no: plan("BTCUSDT", "long"),
  },
  {
    id: "MR-09",
    states: { "PAIR:SMT-BTC-ETH": "btc_swept_eth_not" },
    yes: [plan("ETHUSDT", "long"), "headwind"],
    no: plan("BTCUSDT", "long"),
  },
  {
    id: "MR-10",
    states: { "PAIR:ETHBTC": "broke_up_retest_holds" },
    yes: [plan("ETHUSDT", "long"), "tailwind"],
    no: plan("SOLUSDT", "long"),
  },
  {
    id: "MR-11",
    states: { "PAIR:ETHBTC": "beyond_line_unconfirmed" },
    yes: [plan("BTCUSDT", "short"), "neutral"],
    no: plan("SOLUSDT", "short"),
  },
  {
    id: "MR-12",
    states: { TOTAL: "rejecting_range_high" },
    yes: [plan("BTCUSDT", "long"), "headwind"],
    no: plan("BTCUSDT", "short"),
  },
  {
    id: "MR-13",
    states: { TOTAL: "struggling_at_key_level" },
    yes: [plan("BTCUSDT", "long"), "headwind"],
    no: plan("ETHUSDT", "long"),
  },
  {
    id: "MR-14",
    states: { TOTAL: "trendline_broken_into_resistance" },
    yes: [plan("SOLUSDT", "long"), "neutral"],
    no: plan("SOLUSDT", "short"),
  },
  {
    id: "MR-15",
    states: { "PAIR:SMT-TOTAL-BTC": "total_swept_btc_not" },
    yes: [plan("BTCUSDT", "short"), "tailwind"],
    no: plan("ETHUSDT", "short"),
  },
  {
    id: "MR-18",
    states: { "PAIR:USDC.D": "trendline_bounce_3drives" },
    yes: [plan("BTCUSDT", "long"), "neutral"],
    no: plan("NQ", "long"),
  },
  {
    id: "MR-19",
    states: { WYCKOFF: "markdown" },
    yes: [plan("BTCUSDT", "long", "weekly"), "headwind"],
    no: plan("BTCUSDT", "long", "daily"),
  },
  {
    id: "MR-20",
    states: { "PAIR:SMT-BTC-ETH": "eth_swept_btc_not" },
    yes: [plan("BTCUSDT", "short"), "tailwind"],
    no: plan("NQ", "short"),
  },
];

describe("market rules file", () => {
  it("holds MR-01 to MR-15 and MR-18 to MR-20 as draft-able rules, none of MR-16 or MR-17", () => {
    const ids = RULES.map((r) => r.id);
    expect(ids).toHaveLength(18);
    expect(ids).toContain("MR-18");
    expect(ids).toContain("MR-19");
    expect(ids).not.toContain("MR-16");
    expect(ids).not.toContain("MR-17");
  });

  it("every rule has an id, a source and a clear confidence", () => {
    for (const r of RULES) {
      expect(r.id).toMatch(/^MR-\d{2}$/);
      expect(r.source.ref.length).toBeGreaterThan(0);
      expect(r.confidence).toBe("clear");
    }
  });

  it("no rule text or note carries a number with three or more digits (no fixed price levels)", () => {
    for (const r of RULES) {
      expect(r.text).not.toMatch(/\d{3,}|\d[.,]\d{3}/);
      expect(r.note).not.toMatch(/\d{3,}|\d[.,]\d{3}/);
    }
  });

  it("states and assets of every rule come from the fixed lists", () => {
    for (const r of RULES) {
      const list = STATE_LISTS[r.if.asset] ?? [];
      expect(list.map((s) => s.id)).toContain(r.if.state);
    }
  });

  it("no rule uses wrong_side_of_trendline until Felix decides D-1", () => {
    expect(RULES.some((r) => r.if.state === "wrong_side_of_trendline")).toBe(false);
  });
});

describe("validateMarketRules", () => {
  const base = RULES[0] as MarketRule;
  it("rejects a text with a price level", () => {
    const r = validateMarketRules({
      rules: [{ ...base, text: "Support at 64000 holds." }],
    });
    expect(r.ok).toBe(false);
  });
  it("rejects an unknown state, a duplicate id and a missing source", () => {
    expect(
      validateMarketRules({ rules: [{ ...base, if: { asset: "USDT.D", state: "nope" } }] }).ok,
    ).toBe(false);
    expect(validateMarketRules({ rules: [base, base] }).ok).toBe(false);
    expect(validateMarketRules({ rules: [{ ...base, source: { kind: "pdf", ref: "" } }] }).ok).toBe(
      false,
    );
  });
  it("rejects a rule that is not clear", () => {
    expect(validateMarketRules({ rules: [{ ...base, confidence: "vague" }] }).ok).toBe(false);
  });
});

describe.each(CASES)("$id", ({ id, states, yes, no }) => {
  it("hits for a matching plan once approved", () => {
    const h = hit(id, states, yes[0]);
    expect(h?.effect).toBe(yes[1]);
    expect(hintLine(h!)).toContain(id);
  });
  it("stays silent for a plan the rule does not name", () => {
    expect(hit(id, states, no)).toBeUndefined();
  });
  it("stays silent without the state", () => {
    expect(hit(id, {}, yes[0])).toBeUndefined();
  });
  it("shows nothing as draft or rejected", () => {
    for (const status of ["draft", "rejected"] as const) {
      const found = evaluateMarketRules(RULES, { states, status: { [id]: status } }, yes[0]).find(
        (h) => h.ruleId === id,
      );
      expect(found).toBeUndefined();
    }
    // no row at all counts as draft
    expect(
      evaluateMarketRules(RULES, { states, status: {} }, yes[0]).some((h) => h.ruleId === id),
    ).toBe(false);
  });
});

describe("plan groups", () => {
  it("BTC and ETH are crypto, the rest of crypto are alts, index and gold are none", () => {
    expect([...symbolGroups("BTCUSDT")].sort()).toEqual(["BTC", "crypto"]);
    expect([...symbolGroups("ETH")].sort()).toEqual(["ETH", "crypto"]);
    expect([...symbolGroups("TAO")].sort()).toEqual(["alts", "crypto"]);
    expect([...symbolGroups("NQ1!")]).toEqual([]);
    expect([...symbolGroups("XAUUSD")]).toEqual([]);
    expect([...symbolGroups("ES")]).toEqual([]);
  });
  it("an unknown pair quoted in USDT counts as an alt", () => {
    expect([...symbolGroups("LINKUSDT")].sort()).toEqual(["alts", "crypto"]);
  });
  it("NQ and gold plans never get a crypto hint, whatever the states", () => {
    const states = Object.fromEntries(RULES.map((r) => [r.if.asset, r.if.state]));
    for (const symbol of ["NQ", "MNQ1!", "ES", "XAUUSD", "GOLD"])
      for (const direction of ["long", "short"] as const)
        expect(
          evaluateMarketRules(RULES, { states, status: approvedAll }, plan(symbol, direction)),
        ).toEqual([]);
  });
});

describe("rule text on screen", () => {
  const states = { "USDT.D": "at_support" };
  it("a hint names the rule, the source and the track record", () => {
    const h = hit("MR-01", states, plan("BTCUSDT", "long"))!;
    const line = hintLine({ ...h, seen: 3, worked: 1 });
    expect(line).toContain("Headwind");
    expect(line).toContain("MR-01");
    expect(line).toContain("019 S. 4");
    expect(line).toContain("tracking, 3 seen");
  });
  it("shows tested only from 20 observations", () => {
    expect(observationLabel(0, 0)).toBe("tracking, 0 seen");
    expect(observationLabel(19, 10)).toBe("tracking, 19 seen");
    expect(observationLabel(20, 12)).toBe("tested: worked 12 of 20");
  });
  it("a hint without a rule id or source is not rendered", () => {
    const h = hit("MR-01", states, plan("BTCUSDT", "long"))!;
    expect(hintLine({ ...h, ruleId: "" })).toBe("");
    expect(hintLine({ ...h, source: "" })).toBe("");
  });
  it("the strip line has id, text, state, effects, source and track record", () => {
    const rule = RULES.find((r) => r.id === "MR-01")!;
    const line = stripLine(rule, 4, 2);
    expect(line).toContain("MR-01");
    expect(line).toContain("USDT.D");
    expect(line).toContain(stateLabel("USDT.D", "at_support"));
    expect(line).toContain("crypto long: headwind");
    expect(line).toContain("crypto short: tailwind");
    expect(line).toContain("019 S. 4");
    expect(line).toContain("tracking, 4 seen");
  });
});

describe("active rules and the AI block", () => {
  it("the strip lists only approved rules whose state is set", () => {
    const states = { "USDT.D": "at_support", OTHERS: "below_key_level" };
    const status = { "MR-01": "approved", "MR-05": "draft" } as const;
    expect(activeRules(RULES, states, status).map((r) => r.id)).toEqual(["MR-01"]);
  });
  it("the <market_rules> block carries only approved rules", () => {
    const block = marketRulesBlock(RULES, { "MR-02": "approved", "MR-01": "rejected" });
    expect(block).toContain("<market_rules>");
    expect(block).toContain("MR-02");
    expect(block).not.toContain("MR-01");
    expect(marketRulesBlock(RULES, {})).toBe("");
  });
});
