import { describe, expect, it } from "vitest";
import {
  addAfterRCheck,
  addAllowedR,
  alertsHint,
  confluenceCount,
  confluenceHints,
  confluenceLabel,
  cvdHint,
  EXTENSION_LEVELS,
  extensionPrice,
  finishProblems,
  focusHint,
  LEVEL_LABELS,
  levelDistance,
  levelText,
  limitIntoMarkdown,
  minRrHint,
  missingRequired,
  noExitTrigger,
  normalizeLevel,
  parseSymbolList,
  TOP_WATCHLIST,
  parseConfluences,
  rangeCheck,
  reactionsFromRulebook,
  reclaimGaps,
  shareHint,
  sortLevels,
  targetR,
  validConfluences,
  validLevels,
  validReactions,
  whyHint,
} from "@/lib/plan-validator";
import { INTRADAY_TEMPLATE } from "@/lib/plan-validator";

const full = {
  symbol: "BTCUSDT",
  direction: "long",
  entry: 100,
  stop: 95,
  invalidation: "Daily close below 61,400.",
  thesis: "Sweep of the Asia low into .618, long to the daily FVG.",
};

describe("WB-07 required fields", () => {
  it("a complete plan has nothing missing", () => {
    expect(missingRequired(full)).toEqual([]);
  });

  it("names the invalidation when it is empty", () => {
    expect(missingRequired({ ...full, invalidation: "  " })).toEqual(["invalidation"]);
    expect(finishProblems({ ...full, invalidation: "", scenarios: [] })).toEqual([
      "Invalidation: the idea is wrong if…",
    ]);
  });

  it("needs all six: asset, direction, entry, stop, invalidation, why", () => {
    expect(
      missingRequired({
        symbol: "",
        direction: "",
        entry: null,
        stop: null,
        invalidation: "",
        thesis: "",
      }),
    ).toEqual(["symbol", "direction", "entry", "stop", "invalidation", "thesis"]);
  });

  it("asks to shorten a why of more than one sentence or 160 characters", () => {
    expect(whyHint(full.thesis)).toBeNull();
    expect(whyHint("Price sweeps the low. Then it reclaims the range.")).toBe(
      "Shorten to one sentence",
    );
    expect(whyHint("x".repeat(161))).toBe("Shorten to one sentence");
    expect(whyHint("Break above 61.400 holds.")).toBeNull();
  });
});

describe("B-130 reclaim gate on PO3 and SFP scenarios", () => {
  it("the template has three slots and the gate on the PO3 and PWL SFP ones", () => {
    expect(INTRADAY_TEMPLATE).toHaveLength(3);
    expect(INTRADAY_TEMPLATE[0]).toMatchObject({ reclaim_required: true });
    expect(INTRADAY_TEMPLATE[1]).toMatchObject({ reclaim_required: true });
    expect(INTRADAY_TEMPLATE[2]!.reclaim_required).toBeUndefined();
    expect(reclaimGaps([...INTRADAY_TEMPLATE])).toEqual([]);
  });

  it('"No reclaim, no trade" missing blocks finishing', () => {
    const without = INTRADAY_TEMPLATE.map((s) => ({ ...s, reclaim_required: undefined }));
    expect(reclaimGaps(without)).toEqual([0, 1]);
    const problems = finishProblems({ ...full, scenarios: without });
    expect(problems.join(" ")).toContain("No reclaim, no trade");
  });

  it("an ordinary scenario is not checked", () => {
    expect(reclaimGaps([{ if: "price sweeps the low", then: "enter" }])).toEqual([]);
  });

  it("the template carries no price level", () => {
    const text = JSON.stringify(INTRADAY_TEMPLATE);
    expect(/\d{4,}|\d[.,]\d{3}/.test(text)).toBe(false);
  });
});

describe("WB-08 range location", () => {
  const base = {
    direction: "long" as const,
    high: 70_000,
    low: 60_000,
    eqBand: [0.45, 0.55] as [number, number],
  };

  it("long at 80% warns", () => {
    const r = rangeCheck({ ...base, entry: 68_000 })!;
    expect(r.label).toBe("Entry at 80% of range (Deep premium)");
    expect(r.notes).toContainEqual({
      tone: "warn",
      text: "Long in deep premium: no new longs by your rule",
    });
  });

  it("short at 20% warns", () => {
    const r = rangeCheck({ ...base, direction: "short", entry: 62_000 })!;
    expect(r.label).toBe("Entry at 20% of range (Deep discount)");
    expect(r.notes[0]).toMatchObject({ tone: "warn" });
  });

  it("shows nothing without range values", () => {
    expect(rangeCheck({ ...base, entry: 68_000, high: null })).toBeNull();
    expect(rangeCheck({ ...base, entry: null })).toBeNull();
    expect(rangeCheck({ ...base, entry: 68_000, high: 60_000, low: 70_000 })).toBeNull();
  });

  it("position 0.50 shows the equilibrium note", () => {
    const r = rangeCheck({ ...base, entry: 65_000 })!;
    expect(r.label).toBe("Entry at 50% of range (Equilibrium)");
    expect(r.notes).toEqual([{ tone: "muted", text: "Equilibrium: observe, plan." }]);
  });

  it("long above the middle is a grey note, not a warning", () => {
    const r = rangeCheck({ ...base, entry: 67_000 })!;
    expect(r.notes).toEqual([{ tone: "muted", text: "Long above the middle" }]);
  });
});

describe("WB-09 targets from a swing", () => {
  it("reproduces the S-034 counter-check", () => {
    expect(extensionPrice(73_532.9, 72_688.0, -2)).toBeCloseTo(75_222.7, 1);
    expect(Math.abs(extensionPrice(73_532.9, 72_688.0, -2.5) - 75_645.1)).toBeLessThan(0.06);
  });

  it("short and long give mirrored prices", () => {
    expect(EXTENSION_LEVELS).toEqual([-1, -2, -2.5, 1.236, 1.414, 1.618]);
    expect(extensionPrice(100, 120, -1)).toBe(80);
    expect(extensionPrice(100, 120, -2)).toBe(60);
    expect(extensionPrice(100, 120, -2.5)).toBe(50);
    expect(extensionPrice(100, 80, -1)).toBe(120);
    expect(extensionPrice(100, 80, -2)).toBe(140);
  });

  it("R per target is distance to entry over distance to stop", () => {
    expect(targetR(95_000, 94_000, 96_400)).toBeCloseTo(1.4, 5);
    expect(targetR(100, 100, 110)).toBeNull();
  });

  it("hints below the minimum only where one is set", () => {
    expect(minRrHint(1.4, 2)).toBe("R:R 1.4 is below your minimum 2.0");
    expect(minRrHint(2.4, 2)).toBeNull();
    expect(minRrHint(1.4, null)).toBeNull();
    expect(minRrHint(null, 2)).toBeNull();
  });

  it("warns when the shares add up to more than 100", () => {
    expect(
      shareHint([
        { price: 1, closePct: 60 },
        { price: 2, closePct: 50 },
      ]),
    ).toBe("Shares add up to 110%, at most 100");
    expect(shareHint([{ price: 1, closePct: 60 }, { price: 2 }])).toBeNull();
  });
});

describe("WB-10 / B-100 confluences", () => {
  it("counts distinct categories, texts do not count", () => {
    const items = parseConfluences(
      JSON.stringify([
        { cat: "Liquidity", note: "PDL sweep" },
        { cat: "Fibs", note: ".618 at 61,200" },
        { cat: "FVG", note: "5m" },
        { cat: "FVG", note: "again" },
        "old free text",
      ]),
    );
    expect(confluenceCount(items)).toBe(3);
    expect(confluenceLabel(items[0]!)).toBe("Liquidity: PDL sweep");
    expect(confluenceLabel(items[4]!)).toBe("old free text");
  });

  it("an old plan with text confluences stays readable", () => {
    expect(parseConfluences('["PDH","SMT"]')).toEqual(["PDH", "SMT"]);
    expect(parseConfluences("not json")).toEqual([]);
  });

  it("hints below two independent confluences", () => {
    expect(confluenceHints([{ cat: "Fibs" }], "weekly")).toEqual([
      "Fewer than 2 independent confluences",
    ]);
  });

  it("a day trade without the Time lens gets the soft hint", () => {
    const hints = confluenceHints([{ cat: "Fibs" }, { cat: "FVG" }], "daily");
    expect(hints).toEqual(["Day trade without a kill zone / session open lens"]);
    expect(confluenceHints([{ cat: "Time" }, { cat: "FVG" }], "daily")).toEqual([]);
  });

  it("validates the stored shape", () => {
    expect(validConfluences(["a", { cat: "Fibs", note: "x" }])).toBe(true);
    expect(validConfluences([{ cat: 3 }])).toBe(false);
    expect(validConfluences([{ cat: "" }])).toBe(false);
  });
});

describe("WB-10 levels as zones (032 p. 3)", () => {
  it("normalizes reversed edges", () => {
    expect(normalizeLevel({ label: "Pivot high", price: 103, priceTo: 100 })).toEqual({
      label: "Pivot high",
      price: 100,
      priceTo: 103,
    });
  });

  it("an old single price stays a single price", () => {
    expect(normalizeLevel({ label: "PDL", price: 62_150 })).toEqual({
      label: "PDL",
      price: 62_150,
    });
    expect(levelText({ label: "PDL", price: 62_150 })).toBe("62150");
  });

  it("shows a zone as from-to and has distance 0 inside it", () => {
    const zone = { label: "Pivot high", price: 100, priceTo: 103 };
    expect(levelText(zone)).toBe("100–103");
    expect(levelDistance(zone, 101)).toBe(0);
    expect(levelDistance(zone, 98)).toBe(2);
    expect(levelDistance(zone, 110)).toBe(7);
    expect(levelDistance({ label: "x" }, 100)).toBeNull();
  });

  it("sorts by distance to the reference and leaves the stop out", () => {
    const sorted = sortLevels(
      [
        { label: "PML", price: 61_400 },
        { label: "EQL", price: 62_150 },
        { label: "Stop", price: 60_000 },
      ],
      62_000,
      60_000,
    );
    expect(sorted.map((l) => l.label)).toEqual(["EQL", "PML"]);
  });

  it("offers pQH and pQL as label suggestions", () => {
    expect(LEVEL_LABELS).toContain("pQH");
    expect(LEVEL_LABELS).toContain("pQL");
  });

  it("validates levels", () => {
    expect(
      validLevels([
        { label: "PDL", price: 1 },
        { label: "Pivot high", price: 1, priceTo: 2 },
      ]),
    ).toBe(true);
    expect(validLevels([{ label: "PDL", price: "1" }])).toBe(false);
    expect(validLevels(Array.from({ length: 31 }, () => ({ label: "x" })))).toBe(false);
  });
});

describe("WB-11 management steps", () => {
  it('shows "No exit trigger written" only when steps and text are empty', () => {
    expect(noExitTrigger([], "  ")).toBe(true);
    expect(noExitTrigger([], "50% at 1R")).toBe(false);
    expect(noExitTrigger([{ when: "TP1", action: "partial" }], "")).toBe(false);
  });

  it("reads the add threshold for WB-17 question 2", () => {
    expect(addAllowedR([{ when: "R ≥ 1.5", action: "add_allowed", r: 1.5 }])).toBe(1.5);
    expect(addAllowedR([{ when: "x", action: "note" }])).toBeNull();
  });

  it("checks the add price against the threshold", () => {
    const i = { direction: "long" as const, avgEntry: 100, stop: 90, requiredR: 1.5 };
    expect(addAfterRCheck({ ...i, addPrice: 112 })).toEqual({ currentR: 1.2, ok: false });
    expect(addAfterRCheck({ ...i, addPrice: 115 })).toEqual({ currentR: 1.5, ok: true });
    expect(addAfterRCheck({ ...i, addPrice: null })).toEqual({ currentR: null, ok: null });
    expect(addAfterRCheck({ ...i, direction: "short", stop: 110, addPrice: 85 })).toEqual({
      currentR: 1.5,
      ok: true,
    });
  });
});

describe("WB-12 / B-102 reactions", () => {
  it("accepts the five keys up to 200 characters", () => {
    expect(validReactions({ plus4r: "x".repeat(200), stop_taken: "y" })).toBe(true);
    expect(validReactions({ plus4r: "x".repeat(201) })).toBe(false);
    expect(validReactions({ other: "x" })).toBe(false);
  });

  it("fills only empty fields from matching rulebook sentences", () => {
    const filled = reactionsFromRulebook(
      [
        {
          prompt: "If I realize mid-trade that I over-risked, I will…",
          rule: "cut to 0.5% at market",
        },
        { prompt: "If my stop gets taken and price keeps going against me, I will…", rule: "" },
        { prompt: "If price runs without me, I will…", rule: "wait for a pullback" },
      ],
      { missed: "my own text" },
    );
    expect(filled).toEqual({ missed: "my own text", over_risked: "cut to 0.5% at market" });
  });
});

describe("WB-13 / WB-14 / B-118", () => {
  const hour = 3_600_000;
  it("reminds about alerts one hour after the plan is finished", () => {
    const readyAt = new Date(0).toISOString();
    expect(alertsHint({ readyAt, alertsSet: false, status: "planned", now: 2 * hour })).toBe(true);
    expect(alertsHint({ readyAt, alertsSet: false, status: "planned", now: hour / 2 })).toBe(false);
    expect(alertsHint({ readyAt, alertsSet: true, status: "planned", now: 2 * hour })).toBe(false);
    expect(alertsHint({ readyAt: null, alertsSet: false, status: "planned", now: 2 * hour })).toBe(
      false,
    );
  });

  it("CVD read points against a long or a short, none and the matching read stay silent", () => {
    expect(cvdHint("long", "upside_failure")).toBe("CVD read points against your long");
    expect(cvdHint("long", "upside_capped")).toBe("CVD read points against your long");
    expect(cvdHint("short", "downside_defended")).toBe("CVD read points against your short");
    expect(cvdHint("short", "upside_failure")).toBeNull();
    expect(cvdHint("long", "")).toBeNull();
  });

  it("warns on a limit long into a Wyckoff markdown", () => {
    expect(
      limitIntoMarkdown({ orderType: "limit", direction: "long", phase: "markdown" }),
    ).toContain("wait for LTF reaction/reclaim");
    expect(
      limitIntoMarkdown({ orderType: "market", direction: "long", phase: "markdown" }),
    ).toBeNull();
    expect(
      limitIntoMarkdown({ orderType: "limit", direction: "short", phase: "markdown" }),
    ).toBeNull();
    expect(
      limitIntoMarkdown({ orderType: "limit", direction: "long", phase: "markup" }),
    ).toBeNull();
  });
});

describe("B-102 focus setup", () => {
  const books = [
    { id: "a", name: "Sweep and reclaim", isFocusSetup: true },
    { id: "b", name: "Other", isFocusSetup: false },
  ];
  it("names the focus setup when the plan uses another", () => {
    expect(focusHint(books, "b")).toBe(
      "Your focus setup is Sweep and reclaim. This plan uses Other.",
    );
    expect(focusHint(books, null)).toBe(
      "Your focus setup is Sweep and reclaim. This plan has no strategy.",
    );
  });
  it("is silent for the focus setup or without one", () => {
    expect(focusHint(books, "a")).toBeNull();
    expect(focusHint([{ id: "b", name: "Other", isFocusSetup: false }], "b")).toBeNull();
  });
});

describe("batch symbol list", () => {
  it("splits on spaces, commas and lines, upper-cases and drops duplicates", () => {
    expect(parseSymbolList("btc, eth\nSOL  sol;xrp")).toEqual(["BTC", "ETH", "SOL", "XRP"]);
    expect(parseSymbolList("  ")).toEqual([]);
  });

  it("the Top 10 preset is ten distinct symbols", () => {
    expect(new Set(TOP_WATCHLIST).size).toBe(10);
    expect(parseSymbolList(TOP_WATCHLIST.join(" "))).toEqual(TOP_WATCHLIST);
  });
});
