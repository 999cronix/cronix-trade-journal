import { describe, expect, it } from "vitest";
import { marketPhase, toDaily, type DailyBar } from "../src/lib/market-phase";
import { nyOffset } from "../src/lib/trainer-sessions";

// a steady daily series: `step` per day, each day's range `range`
const series = (days: number, step: number, range: (i: number) => number): DailyBar[] =>
  Array.from({ length: days }, (_, i) => {
    const c = 1000 + i * step;
    return {
      day: 20_000 + i,
      open: c - step,
      high: c + range(i) / 2,
      low: c - range(i) / 2,
      close: c,
    };
  });

describe("marketPhase", () => {
  it("reads an uptrend, a downtrend and a flat market", () => {
    expect(
      marketPhase(
        series(120, 5, () => 10),
        20_120,
      )?.trend,
    ).toBe("Trend up");
    expect(
      marketPhase(
        series(120, -5, () => 10),
        20_120,
      )?.trend,
    ).toBe("Trend down");
    expect(
      marketPhase(
        series(120, 0, () => 10),
        20_120,
      )?.trend,
    ).toBe("Range");
  });

  it("ranks today's volatility against the year before and ignores the trade's own day", () => {
    const calmThenWild = series(200, 0, (i) => (i >= 185 ? 60 : 10));
    expect(marketPhase(calmThenWild, 20_200)?.volatility).toBe("High vol");
    const wildThenCalm = series(200, 0, (i) => (i >= 185 ? 2 : 10));
    expect(marketPhase(wildThenCalm, 20_200)?.volatility).toBe("Low vol");
    // the day itself (index 199 → day 20_199) is not used for a trade on day 20_199
    expect(
      marketPhase(
        series(200, 0, (i) => (i === 199 ? 500 : 10)),
        20_199,
      )?.volatility,
    ).not.toBe("High vol");
    expect(
      marketPhase(
        series(30, 1, () => 10),
        20_030,
      ),
    ).toBeNull();
  });

  it("names the month and weekday of the trade's day", () => {
    const day = Date.UTC(2026, 8, 25) / 86_400_000; // Fri 25 Sep 2026
    const bars = series(120, 1, () => 10).map((b, i) => ({ ...b, day: day - 120 + i }));
    expect(marketPhase(bars, day)).toMatchObject({ month: "Sep", weekday: "Fri" });
  });
});

describe("toDaily", () => {
  it("starts a session day at 18:00 New York", () => {
    const bar = (iso: string, price: number) => ({
      time: Date.parse(iso),
      open: price,
      high: price,
      low: price,
      close: price,
    });
    const days = toDaily(
      [
        bar("2026-07-14T21:59:00Z", 10), // 17:59 NY Tue → Tuesday's session
        bar("2026-07-14T22:00:00Z", 20), // 18:00 NY Tue → Wednesday's session
        bar("2026-07-15T14:00:00Z", 30),
      ],
      nyOffset,
    );
    expect(days.map((d) => [d.open, d.close])).toEqual([
      [10, 10],
      [20, 30],
    ]);
    expect(new Date(days[1]!.day * 86_400_000).toISOString().slice(0, 10)).toBe("2026-07-15");
  });
});
