import { describe, expect, it } from "vitest";
import {
  isReducedWeek,
  joinWeekTypes,
  parseWeekTypes,
  suggestWeekTypes,
  weekHints,
  weekRiskInput,
} from "../src/lib/week-plan";
import { defaultRulebook, riskCheck } from "../src/lib/rulebook";

describe("week types", () => {
  it("defaults to normal and keeps the order of the list", () => {
    expect(parseWeekTypes("")).toEqual(["normal"]);
    expect(parseWeekTypes("month_end,nfp")).toEqual(["nfp", "month_end"]);
    expect(parseWeekTypes("junk,nfp")).toEqual(["nfp"]);
  });
  it("normal excludes every other type", () => {
    expect(joinWeekTypes(["normal", "nfp"])).toBe("nfp");
    expect(joinWeekTypes([])).toBe("normal");
    expect(isReducedWeek(["normal"])).toBe(false);
    expect(isReducedWeek(["fomc"])).toBe(true);
  });
});

describe("suggestWeekTypes", () => {
  it("suggests month-end for the week with the last trading day of the month", () => {
    // Thu 30 Apr 2026 is the last trading day of April
    expect(suggestWeekTypes("2026-04-27", [])).toEqual(["month_end"]);
    // 31 Oct 2026 is a Saturday, so Friday the 30th is the last trading day
    expect(suggestWeekTypes("2026-10-26", [])).toEqual(["month_end"]);
  });
  it("suggests nothing in a mid-month week without news", () => {
    expect(suggestWeekTypes("2026-10-12", ["Quiet"])).toEqual([]);
  });
  it("takes NFP, CPI, FOMC and holiday from the stored news week", () => {
    expect(suggestWeekTypes("2026-10-12", ["NFP", "OPEX", "Holiday"])).toEqual(["nfp", "holiday"]);
    expect(suggestWeekTypes("2026-10-12", ["CPI", "FOMC"])).toEqual(["fomc", "cpi"]);
  });
});

describe("weekHints", () => {
  it("shows the NFP rule with the Tuesday or Thursday window and wider stops", () => {
    const text = weekHints(["nfp"])
      .map((h) => h.text)
      .join(" ");
    expect(text).toContain("Tuesday or Thursday");
    expect(text).toContain("wider stops");
    expect(text).toContain("low-probability environment");
  });
  it("the NFP rule is hidden in a normal week", () => {
    expect(weekHints(["normal"])).toEqual([]);
  });
  it("carries the FOMC, month-end and summer texts", () => {
    const all = weekHints(["fomc", "month_end", "summer_chop"]).map((h) => h.text);
    expect(all.join(" ")).toContain("Weekly candle closing on FOMC is unreliable");
    expect(all.join(" ")).toContain("proper Weekly and Monthly close");
    expect(all.join(" ")).toContain("Summer / low-liquidity");
  });
});

describe("week risk in the plan check", () => {
  const rb = defaultRulebook();
  it("an NFP week lowers the yellow line to the reduced risk, a normal week does not", () => {
    const plain = riskCheck(rb, { riskPct: 0.8 });
    expect(plain.level).toBe("ok");
    const nfp = riskCheck(rb, { riskPct: 0.8, week: weekRiskInput(["nfp"], null) });
    expect(nfp.level).toBe("caution");
    expect(nfp.softPct).toBe(rb.reducedRiskPct);
    expect(nfp.message).toContain("NFP");
    expect(riskCheck(rb, { riskPct: 0.8, week: weekRiskInput(["normal"], null) }).level).toBe("ok");
  });
  it("the risk of the week overrides; a normal week without a risk has no week check", () => {
    const week = weekRiskInput(["nfp"], 0.5);
    expect(riskCheck(rb, { riskPct: 0.6, week }).softPct).toBe(0.5);
    expect(riskCheck(rb, { riskPct: 0.6, week }).level).toBe("caution");
    expect(riskCheck(rb, { riskPct: 0.5, week }).level).toBe("ok");
    expect(weekRiskInput(["normal"], null)).toBeNull();
    expect(weekRiskInput(["normal"], 0.5)?.riskPct).toBe(0.5);
  });
  it("on an event day the week risk still overrides the halved reduced risk", () => {
    const week = weekRiskInput(["cpi"], 0.5);
    expect(riskCheck(rb, { riskPct: 0.4, eventDay: true, week }).softPct).toBe(0.5);
  });
  it("never lifts or lowers the cap", () => {
    const check = riskCheck(rb, { riskPct: 2, week: weekRiskInput(["nfp"], 0.5) });
    expect(check.level).toBe("over");
    expect(check.capPct).toBe(rb.maxRiskPct);
  });
});
