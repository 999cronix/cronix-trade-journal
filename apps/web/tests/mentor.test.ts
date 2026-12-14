import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkKnowledge, instrumentClass, parseKnowledge } from "../src/lib/kb";
import { answerOf, checkAnswer, citeTitles } from "../src/lib/mentor-check";
import { sessionSignals, tradeSignals, type SignalTrade } from "../src/lib/mentor-signals";
import { selectKnowledge } from "../src/server/kb-index";

const md = readFileSync(join(__dirname, "../knowledge/mentor.md"), "utf8");
const sections = parseKnowledge(md);

describe("knowledge base file", () => {
  it("parses into sections with no dead refs or duplicates", () => {
    expect(sections.length).toBeGreaterThan(60);
    expect(checkKnowledge(sections)).toEqual([]);
    const pb = sections.find((s) => s.id === "setup-pb")!;
    expect(pb).toMatchObject({ use: "futures", core: false });
    expect(pb.refs).toContain("mgmt-pb");
    expect(pb.body).toContain("highest-timeframe FVG");
    expect(sections.filter((s) => s.core).map((s) => s.id)).toEqual([
      "core-principles",
      "source-routing",
      "own-data",
      "voice",
      "dont-say",
    ]);
  });

  it("every signal the journal can raise is explained by some section", () => {
    const explained = new Set(sections.flatMap((s) => s.signals));
    for (const sig of [
      "no-plan",
      "plan-broken-win",
      "plan-followed-loss",
      "be-exit",
      "gave-back",
      "early-exit",
      "stop-moved",
      "big-loss",
      "size-over-plan",
      "entry-worse",
      "outside-window",
      "quick-reentry",
      "over-max-trades",
      "repeat-mistake",
      "loss-streak",
    ])
      expect(explained.has(sig), sig).toBe(true);
  });
});

describe("selectKnowledge", () => {
  const ids = (q: Parameters<typeof selectKnowledge>[0]) => selectKnowledge(q).map((s) => s.id);

  it("turns TP1 missed then break-even into the trailing techniques", () => {
    const got = ids({ terms: [], signals: ["be-exit"], cls: "futures" });
    expect(got.slice(0, 5)).toEqual([
      "core-principles",
      "source-routing",
      "own-data",
      "voice",
      "dont-say",
    ]);
    expect(got).toContain("dx-tp1-be");
    expect(got).toContain("mgmt-trailing");
    expect(got).toContain("psy-greed");
  });

  it("finds FOMO from the trader's own words, German included", () => {
    expect(ids({ terms: ["Hatte FOMO, bin hinterher"], signals: [], cls: "futures" })).toContain(
      "psy-fomo",
    );
  });

  it("routes execution rules by instrument", () => {
    const nq = ids({ terms: ["entry model setup"], signals: [], cls: "futures" });
    const btc = ids({ terms: ["entry model setup"], signals: [], cls: "crypto" });
    expect(nq).not.toContain("setup-stefan-1");
    expect(btc).not.toContain("setup-pb");
    // ICT only when asked for by name, never pulled in along the way
    expect(ids({ terms: ["sweep"], signals: [], cls: "futures" })).not.toContain("ict-entry");
    expect(ids({ terms: ["ICT OTE"], signals: [], cls: "futures" })).toContain("ict-entry");
  });
});

const base: SignalTrade = {
  symbol: "NQ",
  direction: "long",
  netPnl: -9.5,
  avgEntry: 18_000,
  avgExit: 18_000.25,
  quantity: 1,
  realizedR: null,
  stopLoss: 17_990,
  openedAt: "2024-07-10T13:45:00Z", // 15:45 Berlin, inside 14:30–17:00
  followedPlan: true,
  plan: { entry: 18_000, stop: 17_990, target: 18_020, size: 1 },
};

describe("tradeSignals", () => {
  it("sees a break-even exit even when costs make it a small loss", () => {
    expect(tradeSignals(base)).toEqual(["plan-followed-loss", "be-exit"]);
  });

  it("flags a wider stop, a bigger size, a worse entry and a trade outside the window", () => {
    const s = tradeSignals({
      ...base,
      avgEntry: 18_003,
      avgExit: 17_985,
      quantity: 2,
      stopLoss: 17_985,
      realizedR: -1.8,
      followedPlan: false,
      openedAt: "2024-07-10T16:10:00Z", // 18:10 Berlin
    });
    expect(s).toEqual(
      expect.arrayContaining([
        "stop-moved",
        "big-loss",
        "size-over-plan",
        "entry-worse",
        "outside-window",
      ]),
    );
  });

  it("measures the 14:30–17:00 window in Berlin time, summer and winter", () => {
    const at = (openedAt: string) => tradeSignals({ ...base, openedAt }).includes("outside-window");
    expect(at("2024-07-10T12:29:00Z")).toBe(true); // 14:29 CEST
    expect(at("2024-07-10T12:30:00Z")).toBe(false); // 14:30 CEST
    expect(at("2024-07-10T14:59:00Z")).toBe(false); // 16:59 CEST
    expect(at("2024-07-10T15:00:00Z")).toBe(true); // 17:00 CEST
    expect(at("2024-01-10T13:29:00Z")).toBe(true); // 14:29 CET
    expect(at("2024-01-10T13:30:00Z")).toBe(false); // 14:30 CET
    expect(at("2024-01-10T15:59:00Z")).toBe(false); // 16:59 CET
    expect(at("2024-01-10T16:00:00Z")).toBe(true); // 17:00 CET
  });

  it("proves a round trip from the excursion: 1R in profit, closed near zero", () => {
    const flat = { ...base, netPnl: -9.5, riskUsd: 200 };
    expect(tradeSignals({ ...flat, mfe: 260 })).toContain("gave-back");
    expect(tradeSignals({ ...flat, mfe: 120 })).not.toContain("gave-back");
    expect(tradeSignals({ ...flat, mfe: 260, netPnl: 150 })).not.toContain("gave-back");
  });

  it("calls a winner closed at a fraction of the planned move an early exit", () => {
    expect(tradeSignals({ ...base, netPnl: 60, avgExit: 18_005 })).toContain("early-exit");
    expect(tradeSignals({ ...base, plan: null })).toContain("no-plan");
  });
});

describe("sessionSignals", () => {
  it("finds a re-entry right after a loss, repeated mistakes and a loss streak", () => {
    const t = (open: string, close: string, pnl: number, mistakes: string[] = []) => ({
      openedAt: `2024-07-10T${open}:00Z`,
      closedAt: `2024-07-10T${close}:00Z`,
      netPnl: pnl,
      mistakes,
    });
    expect(
      sessionSignals([
        t("13:30", "13:40", -100, ["FOMO"]),
        t("13:45", "13:50", -100, ["fomo"]),
        t("14:30", "14:40", -100, ["FOMO"]),
      ]),
    ).toEqual(["quick-reentry", "repeat-mistake", "loss-streak"]);
  });
});

describe("mentor answer checks", () => {
  const shape = { maxBullets: 3, maxWords: 60, nextPrefix: "Next:" };
  const opts = {
    facts: "Net P&L -9.50, realised R 0.00",
    knowledgeText: "",
    knowledgeIds: ["mgmt-trailing"],
    shape,
  };

  it("shows only the answer, never the analysis", () => {
    expect(answerOf("<analysis>think</analysis>\n<answer>\n- a\nNext: b\n</answer>")).toBe(
      "- a\nNext: b",
    );
    expect(answerOf("<analysis>x</analysis> plain")).toBe("plain");
    expect(answerOf("<answer>- a\n- **Next:** do b</answer>")).toBe("- a\nNext: do b");
  });

  it("accepts a short grounded answer with a known citation", () => {
    const ok =
      "- Closed at break-even, -9.50 after costs [KB:mgmt-trailing].\nNext: take TP1 at 1:1.";
    expect(checkAnswer(ok, opts).problems).toEqual([]);
  });

  it("rejects invented numbers, unknown sections, long answers and a missing Next line", () => {
    const bad = "- You took 7 trades [KB:psy-fomo].\n- a\n- b\n- c";
    const { problems, unverified } = checkAnswer(bad, opts);
    expect(unverified).toEqual([7]);
    expect(problems.join(" | ")).toMatch(/4 bullets.*Next:.*psy-fomo.*numbers not in the facts: 7/);
    expect(checkAnswer("Not enough data: no trades.", opts).problems).toEqual([]);
  });

  it("takes the citations out of the text and lists them", () => {
    expect(
      citeTitles("- Trail it [KB:mgmt-trailing].", [
        { id: "mgmt-trailing", title: "Profit trailing techniques" },
      ]),
    ).toEqual({
      text: "- Trail it.",
      sources: [{ id: "mgmt-trailing", title: "Profit trailing techniques" }],
    });
  });
});

describe("instrumentClass", () => {
  it("knows futures, gold and crypto", () => {
    expect(instrumentClass(["NQ", "XAUUSD", "USTEC", "XAUUSDT"])).toBe("futures");
    expect(instrumentClass(["BTCUSDT"])).toBe("crypto");
    expect(instrumentClass(["NQ", "ETHUSDT"])).toBe("mixed");
  });
});

describe("impliedMultiplier", () => {
  it("reads dollars per point from the trade's own result, only when it is clean", async () => {
    const { impliedMultiplier } = await import("../src/server/auto-excursions");
    expect(impliedMultiplier({ grossPnl: -50, avgEntry: 4258, avgExit: 4268, quantity: 5 })).toBe(
      1,
    );
    expect(impliedMultiplier({ grossPnl: 400, avgEntry: 100, avgExit: 110, quantity: 2 })).toBe(20);
    expect(
      impliedMultiplier({ grossPnl: 37, avgEntry: 100, avgExit: 110, quantity: 1 }),
    ).toBeUndefined();
    expect(
      impliedMultiplier({ grossPnl: 0, avgEntry: 100, avgExit: 100, quantity: 1 }),
    ).toBeUndefined();
  });
});
