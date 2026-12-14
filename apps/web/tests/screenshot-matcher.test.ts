import { describe, expect, it } from "vitest";
import {
  matchScreenshotToTarget,
  parseScreenshotName,
  type MatchCandidates,
} from "../src/lib/screenshot-matcher";

const trade = (key: string, symbol: string, openedAt: string, closedAt: string | null) => ({
  key,
  symbol,
  direction: "long" as const,
  openedAt,
  closedAt,
});
const candidates: MatchCandidates = {
  trades: [
    trade("t-btc", "BTCUSDT", "2026-07-02T14:30:00.000Z", "2026-07-02T15:10:00.000Z"),
    trade("t-eth", "ETHUSDT", "2026-07-02T09:20:00.000Z", "2026-07-02T10:05:00.000Z"),
    trade("t-late", "ETHUSDT", "2026-07-02T18:00:00.000Z", null),
  ],
  plans: [
    { id: "p-xau", symbol: "XAUUSD", title: "Gold long", plannedAt: "2026-07-02T06:00:00.000Z" },
  ],
  outlooks: [{ id: "o-nq", asset: "NQ", period: "2026-07-02" }],
};
const base = { timeZone: "UTC" };

describe("parseScreenshotName", () => {
  it("reads TradingView names with seconds", () => {
    expect(parseScreenshotName("BTCUSDT_2026-07-02_14-32-10.png")).toEqual({
      symbol: "BTCUSDT",
      date: "2026-07-02",
      time: "14:32",
    });
  });
  it("strips an exchange prefix and a futures suffix", () => {
    expect(parseScreenshotName("CME_MINI_NQ1!_2026-07-02_14-32.png")?.symbol).toBe("NQ");
  });
  it("returns null for names without a date", () => {
    expect(parseScreenshotName("Screenshot 2026-07-02 at 14.32.png")).toBeNull();
  });
});

describe("matchScreenshotToTarget", () => {
  it("S-1/S-3 rule 1: an open trade page wins over everything", () => {
    const r = matchScreenshotToTarget(
      {
        filename: "BTCUSDT_2026-07-02_14-32-10.png",
        ...base,
        activePageContext: { tradeId: "t-eth" },
      },
      candidates,
    );
    expect(r.primary).toMatchObject({ ownerType: "trade", ownerId: "t-eth", reason: "page" });
  });
  it("an open plan or journal day page is the owner", () => {
    expect(
      matchScreenshotToTarget(
        { filename: "x.png", ...base, activePageContext: { planId: "p-xau" } },
        candidates,
      ).primary,
    ).toMatchObject({ ownerType: "plan", ownerId: "p-xau" });
    expect(
      matchScreenshotToTarget(
        { filename: "x.png", ...base, activePageContext: { date: "2026-07-02" } },
        candidates,
      ).primary,
    ).toMatchObject({ ownerType: "day", ownerId: "2026-07-02" });
  });
  it("rule 2: BTCUSDT 14-32 lands on the BTC trade opened 14:30 (within 15 minutes)", () => {
    const r = matchScreenshotToTarget(
      { filename: "BTCUSDT_2026-07-02_14-32-10.png", ...base },
      candidates,
    );
    expect(r.primary).toMatchObject({
      ownerType: "trade",
      ownerId: "t-btc",
      reason: "time-window",
    });
  });
  it("accepts a time inside the trade, and 15 minutes after the exit, but not 16", () => {
    const reason = (t: string) =>
      matchScreenshotToTarget({ filename: `BTCUSDT_2026-07-02_${t}.png`, ...base }, candidates)
        .primary.reason;
    expect(reason("14-50")).toBe("time-window");
    expect(reason("15-25")).toBe("time-window");
    expect(reason("15-26")).not.toBe("time-window");
  });
  it("uses File.lastModified when the name has no time, in the journal time zone", () => {
    const r = matchScreenshotToTarget(
      {
        filename: "BTCUSDT_2026-07-02.png",
        lastModified: Date.parse("2026-07-02T16:30:00+02:00"),
        timeZone: "Europe/Berlin",
      },
      candidates,
    );
    expect(r.primary).toMatchObject({ ownerType: "trade", ownerId: "t-btc" });
  });
  it("W-39: a known symbol without a trade in the window goes to that day's plan", () => {
    const r = matchScreenshotToTarget(
      { filename: "XAUUSD_2026-07-02_12-00.png", ...base },
      candidates,
    );
    expect(r.primary).toMatchObject({ ownerType: "plan", ownerId: "p-xau", reason: "plan-symbol" });
  });
  it("then to the asset outlook of that symbol", () => {
    const r = matchScreenshotToTarget(
      { filename: "NQ1!_2026-07-02_12-00.png", ...base },
      candidates,
    );
    expect(r.primary).toMatchObject({ ownerType: "outlook", ownerId: "o-nq" });
  });
  it("rule 4: no symbol offers the 3 trades of the day nearest in time, then the day", () => {
    const r = matchScreenshotToTarget(
      { filename: "Bild.png", lastModified: Date.parse("2026-07-02T14:40:00Z"), ...base },
      candidates,
    );
    expect(r.primary).toMatchObject({ ownerType: "trade", ownerId: "t-btc" });
    expect(r.alternatives.map((a) => a.ownerId)).toEqual(["t-late", "t-eth", "2026-07-02"]);
    const none = matchScreenshotToTarget(
      { filename: "Bild.png", lastModified: Date.parse("2026-07-03T10:00:00Z"), ...base },
      candidates,
    );
    expect(none.primary).toMatchObject({ ownerType: "day", ownerId: "2026-07-03" });
  });
  it("a suggestion is never silent: it always offers a day as a way out", () => {
    const r = matchScreenshotToTarget(
      { filename: "BTCUSDT_2026-07-02_14-32.png", ...base },
      candidates,
    );
    expect(r.alternatives.at(-1)).toMatchObject({ ownerType: "day", ownerId: "2026-07-02" });
  });
});
