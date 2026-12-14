import { describe, it, expect } from "vitest";
import { cleanReplayBars, type ReplayBar } from "@/server/replay-data";

describe("cleanReplayBars (BT-12..15)", () => {
  it("drops non-finite rows, repeated and backwards timestamps", () => {
    const bars: ReplayBar[] = [
      [1000, 10, 11, 9, 10, 5],
      [1000, 10, 12, 9, 11, 5], // duplicate timestamp
      [2000, NaN, 11, 9, 10, 5], // broken value
      [500, 10, 11, 9, 10, 5], // backwards
      [3000, 10, 11, 9, 10, 5],
    ];
    expect(cleanReplayBars(bars).map((b) => b[0])).toEqual([1000, 3000]);
  });
  it("repairs high/low so they enclose open and close, and clamps negative volume", () => {
    const [bar] = cleanReplayBars([[1000, 10, 9, 11, 12, -3]]);
    expect(bar).toEqual([1000, 10, 12, 9, 12, 0]);
  });

  const HOUR = 3_600_000;
  it("keeps a weekend gap as it is, without filler candles", () => {
    const friClose = Date.UTC(2024, 2, 8, 21, 59); // Fri 21:59 UTC
    const sunOpen = Date.UTC(2024, 2, 10, 22, 0); // Sun 22:00 UTC
    const out = cleanReplayBars([
      [friClose, 10, 11, 9, 10, 1],
      [sunOpen, 12, 13, 11, 12, 1],
    ]);
    expect(out.map((b) => b[0])).toEqual([friClose, sunOpen]);
  });
  it("leaves epoch milliseconds untouched across the daylight-saving jump", () => {
    // EU summer time starts 2024-03-31 01:00 UTC; the data is UTC, so nothing may shift
    const before = Date.UTC(2024, 2, 31, 0, 59);
    const after = before + 60_000;
    const out = cleanReplayBars([
      [before, 10, 11, 9, 10, 1],
      [after, 10, 11, 9, 10, 1],
      [after + HOUR, 10, 11, 9, 10, 1],
    ]);
    expect(out.map((b) => b[0])).toEqual([before, after, after + HOUR]);
  });
  it("keeps the first row when a rollover repeats a timestamp", () => {
    const t = Date.UTC(2024, 2, 4, 22, 0);
    const out = cleanReplayBars([
      [t, 10, 11, 9, 10, 5],
      [t, 50, 60, 40, 55, 9], // repeated by the rollover with other values
      [t + 60_000, 10, 11, 9, 10, 5],
    ]);
    expect(out).toEqual([
      [t, 10, 11, 9, 10, 5],
      [t + 60_000, 10, 11, 9, 10, 5],
    ]);
  });
});
