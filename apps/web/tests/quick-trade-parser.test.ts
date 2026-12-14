import { describe, expect, it } from "vitest";
import { parseQuickTradeLine, withQuickLine } from "../src/lib/quick-trade-parser";

describe("parseQuickTradeLine", () => {
  it("reads symbol, direction, entry, stop, target and R", () => {
    const parsed = parseQuickTradeLine("NQ long 21500 sl 21450 tp 21600 1R");
    expect(parsed).toMatchObject({
      ok: true,
      symbol: "NQ",
      direction: "long",
      entry: 21500,
      stop: 21450,
      target: 21600,
      riskR: 1,
      stopDistance: 50,
      rewardR: 2,
      warnings: [],
    });
  });

  it("accepts a short with decimal commas and decimal points", () => {
    const parsed = parseQuickTradeLine("xauusd SHORT 2350,5 stop 2355.25 target 2340 0.5R");
    expect(parsed).toMatchObject({
      ok: true,
      symbol: "XAUUSD",
      direction: "short",
      entry: 2350.5,
      stop: 2355.25,
      target: 2340,
      riskR: 0.5,
    });
  });

  it("reads a thousands dot with a decimal comma and a quantity", () => {
    const parsed = parseQuickTradeLine("BTCUSDT long @ 95.000,5 sl 94200 2x");
    expect(parsed).toMatchObject({ ok: true, entry: 95000.5, stop: 94200, quantity: 2 });
  });

  it("works with only symbol, direction and entry", () => {
    const parsed = parseQuickTradeLine("ES short 5400");
    expect(parsed).toMatchObject({ ok: true, symbol: "ES", direction: "short", entry: 5400 });
    expect(parsed.ok && parsed.stop).toBeUndefined();
  });

  it("warns when stop or target are on the wrong side", () => {
    const parsed = parseQuickTradeLine("NQ long 21500 sl 21550 tp 21400");
    expect(parsed.ok && parsed.warnings).toEqual([
      "Stop is above the entry of a long.",
      "Target is below the entry of a long.",
    ]);
  });

  it("rejects incomplete or unknown input with a reason", () => {
    expect(parseQuickTradeLine("")).toEqual({
      ok: false,
      error: "Type e.g. NQ long 21500 sl 21450 tp 21600 1R",
    });
    expect(parseQuickTradeLine("NQ 21500")).toMatchObject({
      ok: false,
      error: expect.stringContaining("long or short"),
    });
    expect(parseQuickTradeLine("NQ long")).toMatchObject({
      ok: false,
      error: expect.stringContaining("entry price"),
    });
    expect(parseQuickTradeLine("NQ long 21500 foo 3")).toMatchObject({
      ok: false,
      error: expect.stringContaining("foo"),
    });
  });
});

describe("ambiguous separators", () => {
  const message = "Write 95000 or 95,000.5 – ambiguous separator";
  it("rejects a single separator with exactly three following digits", () => {
    expect(parseQuickTradeLine("BTCUSDT long 95,000")).toEqual({ ok: false, error: message });
    expect(parseQuickTradeLine("BTCUSDT long 95000 sl 1.000")).toEqual({
      ok: false,
      error: message,
    });
  });

  it("keeps forex precision and long integer parts valid", () => {
    expect(parseQuickTradeLine("EURUSD long 1.0850 sl 1.0800")).toMatchObject({
      ok: true,
      entry: 1.085,
      stop: 1.08,
    });
    expect(parseQuickTradeLine("XAUUSD long 2350.250")).toMatchObject({ ok: true, entry: 2350.25 });
    expect(parseQuickTradeLine("BTCUSDT long 95.000,5")).toMatchObject({
      ok: true,
      entry: 95000.5,
    });
  });
});

describe("rounding", () => {
  it("prints stop distance and reward R without float noise", () => {
    const parsed = parseQuickTradeLine("EURUSD long 1.0850 sl 1.0800 tp 1.0950");
    expect(parsed).toMatchObject({ ok: true, stopDistance: 0.005, rewardR: 2 });
    const odd = parseQuickTradeLine("NQ long 21500.3 sl 21450.1");
    expect(odd).toMatchObject({ ok: true, stopDistance: 50.2 });
  });
});

describe("withQuickLine", () => {
  const parsed = (line: string) => {
    const result = parseQuickTradeLine(line);
    if (!result.ok) throw new Error(result.error);
    return result;
  };

  it("adds a marked line in front of free text", () => {
    expect(withQuickLine("my setup", parsed("NQ long 21500 sl 21450 tp 21600 1R"))).toBe(
      "[quick] SL 21450 · TP 21600 · R 1\nmy setup",
    );
  });

  it("replaces only the marked line and never free text", () => {
    const notes = "Plan: keep this\n[quick] SL 1 · TP 2\nthoughts";
    expect(withQuickLine(notes, parsed("NQ long 21500 sl 21450"))).toBe(
      "Plan: keep this\n[quick] SL 21450\nthoughts",
    );
  });

  it("removes the marked line when there is nothing to record", () => {
    expect(withQuickLine("[quick] SL 1\ntext", parsed("NQ long 21500"))).toBe("text");
  });
});
