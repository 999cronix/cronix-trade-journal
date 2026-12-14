import { describe, it, expect } from "vitest";
import {
  OTHER_KEY,
  assetFor,
  assetsFor,
  customAsset,
  periodDate,
  periodKey,
  shiftPeriod,
} from "@/lib/outlook-assets";

const DAILY = [
  "BTC",
  "ETH",
  "NQ",
  "SP500",
  "XAU",
  "SOL",
  "HYPE",
  "TAO",
  "SUI",
  "ZEC",
  "ONDO",
  "DOGE",
  "XRP",
  "NEAR",
];

describe("assetFor", () => {
  it("maps plan symbols and aliases to asset cards", () => {
    expect(assetFor("BTCUSDT")).toBe("BTC");
    expect(assetFor("MNQ")).toBe("NQ");
    expect(assetFor("ustec")).toBe("NQ");
    expect(assetFor("XAUUSD")).toBe("XAU");
    expect(assetFor("ES")).toBe("SP500");
    expect(assetFor("USDT.D")).toBe("USDT.D");
    expect(assetFor("AAPL")).toBe(OTHER_KEY);
  });
});

describe("assetsFor", () => {
  it("lists daily assets in order", () => {
    expect(assetsFor("daily").map((a) => a.key)).toEqual(DAILY);
  });

  it("puts the HTF assets first in the weekly view", () => {
    const keys = assetsFor("weekly").map((a) => a.key);
    expect(keys.slice(0, 5)).toEqual(["USDT.D", "TOTAL", "OTHERS", "DXY", "BTC"]);
    expect(keys).toHaveLength(18);
  });
});

describe("periodKey", () => {
  it("uses the local date for daily and ISO weeks for weekly", () => {
    expect(periodKey("daily", new Date(2026, 9, 12))).toBe("2026-10-12");
    expect(periodKey("weekly", new Date(2026, 9, 12))).toBe("2026-W42");
    expect(periodKey("weekly", new Date(2027, 0, 1))).toBe("2026-W53");
    expect(periodKey("weekly", new Date(2024, 11, 30))).toBe("2025-W01");
  });
});

describe("custom assets and period navigation", () => {
  it("adds an asset with aliases and maps its symbols", () => {
    const link = customAsset("LINK", "LINKUSDT, CHAINLINK")!;
    expect(link).toMatchObject({ key: "LINK", aliases: ["LINKUSDT", "CHAINLINK"] });
    expect(assetFor("LINKUSDT", [link])).toBe("LINK");
    expect(assetFor("LINKUSDT")).toBe(OTHER_KEY);
    expect(assetsFor("daily", [link]).at(-1)?.key).toBe("LINK");
  });
  it("rejects blanks and built-in or duplicate names", () => {
    expect(customAsset("  ", "")).toBeNull();
    expect(customAsset("btc", "")).toBeNull();
    const a = customAsset("AVAX", "")!;
    expect(customAsset("avax", "", [a])).toBeNull();
  });
  it("steps days and weeks, across month and year boundaries", () => {
    expect(shiftPeriod("daily", "2026-10-12", -1)).toBe("2026-10-11");
    expect(shiftPeriod("daily", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftPeriod("weekly", "2026-W42", -1)).toBe("2026-W41");
    expect(shiftPeriod("weekly", "2026-W53", 1)).toBe("2027-W01");
    expect(periodKey("weekly", periodDate("weekly", "2024-W01"))).toBe("2024-W01");
  });
});
