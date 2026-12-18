import { describe, it, expect } from "vitest";
import { aggregate, aggregateUpTo, timeframesAbove, type Bar } from "@/lib/trainer-bars";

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

describe("multi-timeframe second chart (BT-80, BT-89)", () => {
  const HOUR = 60;
  const all: Bar[] = Array.from({ length: 6 * HOUR }, (_, i) => bar(10 * HOUR + i, 100 + i));
  const at = (minuteOfDay: number) => minuteOfDay * MIN;

  it("cursor mid-H1: the running candle holds high/low/close only up to the cursor", () => {
    const out = aggregateUpTo(all, at(11 * HOUR + 20), "1h", MIN);
    const last = out[out.length - 1]!;
    expect(last.timestamp).toBe(at(11 * HOUR));
    expect(last.open).toBe(100 + HOUR);
    expect(last.close).toBe(100 + HOUR + 20);
    expect(last.high).toBe(100 + HOUR + 20 + 1);
    expect(last.volume).toBe(21);
  });

  it("never returns a candle that starts after the cursor", () => {
    for (const cursor of [
      at(10 * HOUR),
      at(10 * HOUR + 59),
      at(12 * HOUR + 7),
      at(15 * HOUR + 59),
    ]) {
      for (const tf of ["15m", "1h", "4h"]) {
        const out = aggregateUpTo(all, cursor, tf, MIN);
        expect(out.every((c) => c.timestamp <= cursor)).toBe(true);
        expect(out.reduce((n, c) => n + c.volume, 0)).toBe(
          all.filter((b) => b.timestamp <= cursor).length,
        );
      }
    }
  });

  it("raw bars after the cursor change nothing (no peeking)", () => {
    const cursor = at(11 * HOUR + 20);
    const spiked = all.map((b) => (b.timestamp > cursor ? { ...b, high: 9999, low: -9999 } : b));
    expect(aggregateUpTo(spiked, cursor, "1h", MIN)).toEqual(aggregateUpTo(all, cursor, "1h", MIN));
  });

  it("offers only timeframes above the main chart", () => {
    expect(timeframesAbove("1m")).toEqual(["5m", "15m", "30m", "1h", "4h", "1d"]);
    expect(timeframesAbove("1h")).toEqual(["4h", "1d"]);
    expect(timeframesAbove("1d")).toEqual([]);
  });
});
