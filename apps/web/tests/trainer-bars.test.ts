import { describe, it, expect } from "vitest";
import { aggregate, type Bar } from "@/lib/trainer-bars";

const MIN = 60_000;
const bar = (minute: number, price: number): Bar => ({
  timestamp: minute * MIN,
  open: price,
  high: price + 1,
  low: price - 1,
  close: price,
  volume: 1,
});

describe("aggregate", () => {
  it("rolls 1m bars into 5m buckets", () => {
    const out = aggregate([bar(0, 100), bar(1, 103), bar(4, 99), bar(5, 110)], "5m", MIN);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      timestamp: 0,
      open: 100,
      high: 104,
      low: 98,
      close: 99,
      volume: 3,
    });
  });

  it("puts the candle after a closed-market break directly next to the last one (no filler bars)", () => {
    const weekend = 2 * 24 * 60;
    const out = aggregate([bar(0, 100), bar(weekend, 130)], "1m", MIN);
    expect(out.map((b) => b.close)).toEqual([100, 130]);
  });
});

describe("aggregate without lookahead (BT-01)", () => {
  const HOUR = 60;
  it("a 1h candle at 10:15 holds only the 1m bars 10:00 to 10:15", () => {
    const all: Bar[] = Array.from({ length: 2 * HOUR }, (_, i) => bar(10 * HOUR + i, 100 + i));
    // the replay reveals the raw bars up to and including 10:15, then aggregates
    const revealed = all.slice(0, 16);
    const out = aggregate(revealed, "1h", MIN);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ timestamp: 10 * HOUR * MIN, open: 100, close: 115, volume: 16 });
    expect(out[0]!.high).toBe(116); // bar(10:15) high = 115 + 1, nothing from 10:16 on
  });
});
