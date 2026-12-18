import { describe, it, expect } from "vitest";
import { computeLevels } from "@/lib/trainer-levels";
import { sessionRanges } from "@/lib/trainer-sessions";
import { dropDrawingsAfter } from "@/lib/trainer-drawings";
import { chartWithinCursor, type Bar } from "@/lib/trainer-bars";

// BT-89: nothing after the replay cursor may reach a level, session line, drawing or screenshot.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const bar = (timestamp: number, high: number, low: number): Bar => ({
  timestamp,
  open: low,
  high,
  low,
  close: high,
  volume: 1,
});
const ALL = { day: true, week: true, month: true, year: true };

describe("computeLevels", () => {
  // Wed 2024-01-10 12:00 UTC is the cursor; the bars after it carry absurd extremes
  const cursor = Date.UTC(2024, 0, 10, 12);
  const past = [
    bar(Date.UTC(2024, 0, 9, 10), 120, 110), // previous day
    bar(Date.UTC(2024, 0, 10, 9), 130, 105), // today, before the cursor
    bar(cursor, 125, 108),
  ];
  const future = [
    bar(cursor + HOUR, 9999, 1), // later the same day
    bar(Date.UTC(2024, 0, 11, 10), 8888, 2),
    bar(Date.UTC(2024, 0, 15, 10), 7777, 3),
  ];

  it("gives the same levels with and without bars after the cursor", () => {
    expect(computeLevels([...past, ...future], cursor, ALL)).toEqual(
      computeLevels(past, cursor, ALL),
    );
  });

  it("current-year high and low stop at the cursor", () => {
    const levels = computeLevels([...past, ...future], cursor, ALL);
    expect(levels.find((l) => l.label === "CYH")?.price).toBe(130);
    expect(levels.find((l) => l.label === "CYL")?.price).toBe(105);
  });
});

describe("sessionRanges", () => {
  it("a running session's high and low ignore bars that were not revealed yet", () => {
    // NY session 09:30-11:00 New York time = 14:30-16:00 UTC in January
    const open = Date.UTC(2024, 0, 10, 14, 30);
    const bars = [
      bar(open, 100, 95),
      bar(open + 60_000, 101, 96),
      bar(open + 120_000, 500, 1), // not revealed yet
    ];
    const revealed = sessionRanges(bars.slice(0, 2));
    expect(revealed).toHaveLength(1);
    expect(revealed[0]).toMatchObject({ hi: 101, lo: 95, endIdx: 1 });
  });
});

describe("dropDrawingsAfter", () => {
  const cursor = 1_000;
  const drawing = (name: string, ...ts: number[]) => ({
    name,
    points: ts.map((timestamp) => ({ timestamp, value: 1 })),
  });

  it("drops a drawing with any anchor after the cursor and keeps the rest", () => {
    const stored = JSON.stringify([
      drawing("segment", 500, 900),
      drawing("segment", 900, 1_500), // second anchor lies in the future
      drawing("horizontalStraightLine", 1_001),
      drawing("segment", 1_000, 1_000), // exactly at the cursor stays
    ]);
    const { json, dropped } = dropDrawingsAfter(stored, cursor);
    expect(dropped).toBe(2);
    expect(JSON.parse(json)).toEqual([
      drawing("segment", 500, 900),
      drawing("segment", 1_000, 1_000),
    ]);
  });

  it("keeps drawings without time anchors and leaves a clean list untouched", () => {
    const stored = JSON.stringify([{ name: "x", points: [{ value: 1 }] }, { name: "y" }]);
    expect(dropDrawingsAfter(stored, cursor)).toEqual({ json: stored, dropped: 0 });
  });
});

describe("chartWithinCursor", () => {
  it("is true only when no chart bar lies after the cursor", () => {
    const bars = [bar(0, 1, 1), bar(60_000, 1, 1)];
    expect(chartWithinCursor(bars, 60_000)).toBe(true);
    expect(chartWithinCursor(bars, 59_999)).toBe(false);
    expect(chartWithinCursor([], 0)).toBe(true);
  });
});
