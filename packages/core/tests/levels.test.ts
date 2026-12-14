import { describe, it, expect } from "vitest";
import { periodStart, previousLevels, sessionRange, type Candle } from "../src/levels";

const c = (iso: string, high: number, low: number): Candle => ({
  time: Date.parse(iso),
  open: low,
  high,
  low,
  close: high,
  volume: 1,
});
const at = (iso: string) => Date.parse(iso);

describe("periodStart", () => {
  it("uses Monday as week start and calendar quarters, all UTC", () => {
    expect(new Date(periodStart("week", at("2026-09-23T15:00:00Z"))).toISOString()).toBe(
      "2026-09-21T00:00:00.000Z",
    );
    expect(new Date(periodStart("week", at("2026-09-27T23:59:00Z"))).toISOString()).toBe(
      "2026-09-21T00:00:00.000Z",
    );
    expect(new Date(periodStart("quarter", at("2026-08-15T00:00:00Z"))).toISOString()).toBe(
      "2026-07-01T00:00:00.000Z",
    );
    expect(new Date(periodStart("year", at("2026-09-23T00:00:00Z"))).toISOString()).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });
});

describe("previousLevels", () => {
  const candles = [
    c("2025-06-10T12:00:00Z", 150, 60), // previous year
    c("2026-06-10T12:00:00Z", 140, 65), // previous quarter
    c("2026-08-10T12:00:00Z", 130, 70), // previous month
    c("2026-09-15T12:00:00Z", 120, 80), // previous week
    c("2026-09-16T12:00:00Z", 118, 85), // previous week
    c("2026-09-21T12:00:00Z", 105, 95), // previous day
    c("2026-09-22T09:00:00Z", 999, 1), // current day, must be ignored
  ];
  const levels = previousLevels(candles, at("2026-09-22T10:00:00Z"));

  it("returns the high/low of each previous complete period", () => {
    expect(levels.pdh).toBe(105);
    expect(levels.pdl).toBe(95);
    expect(levels.pwh).toBe(120);
    expect(levels.pwl).toBe(80);
    expect(levels.pyh).toBe(150);
    expect(levels.pyl).toBe(60);
  });

  it("never includes the current period and returns null when a period has no candles", () => {
    expect(levels.pdh).not.toBe(999);
    // September candles are all in the current month; August has 130/70.
    expect(levels.pmh).toBe(130);
    expect(levels.pml).toBe(70);
    // Previous quarter (Apr-Jun 2026) holds only the June candle.
    expect(levels.pqh).toBe(140);
    expect(levels.pql).toBe(65);
    expect(previousLevels([], at("2026-09-22T10:00:00Z")).pdh).toBeNull();
  });
});

describe("sessionRange", () => {
  const candles = [
    c("2026-09-21T15:00:00Z", 110, 100), // yesterday New York
    c("2026-09-22T02:00:00Z", 100, 95), // Asia today
    c("2026-09-22T08:00:00Z", 101, 99), // London today
    c("2026-09-22T09:00:00Z", 103, 98),
    c("2026-09-22T10:00:00Z", 500, 1), // opens at `at`, must be ignored
  ];
  const now = at("2026-09-22T10:00:00Z");

  it("returns the running session while inside it, without looking ahead", () => {
    const london = sessionRange(candles, now, "london")!;
    expect(london).toMatchObject({ high: 103, low: 98, active: true });
  });

  it("returns a finished session as inactive", () => {
    expect(sessionRange(candles, now, "asia")).toMatchObject({ high: 100, low: 95, active: false });
  });

  it("falls back to the previous day's session that has not started yet today", () => {
    expect(sessionRange(candles, now, "newyork")).toMatchObject({
      high: 110,
      low: 100,
      active: false,
    });
  });

  it("returns null without candles in the session", () => {
    expect(sessionRange([], now, "london")).toBeNull();
  });

  it("follows daylight saving: New York opens 13:30 UTC in summer and 14:30 UTC in winter", () => {
    const winter = [
      c("2026-01-14T14:00:00Z", 300, 1), // 09:00 EST, before the open, must be excluded
      c("2026-01-14T15:00:00Z", 50, 40), // inside the previous New York session
    ];
    expect(sessionRange(winter, at("2026-01-15T14:00:00Z"), "newyork")).toMatchObject({
      high: 50,
      low: 40,
      start: at("2026-01-14T14:30:00Z"),
    });
    expect(sessionRange(winter, at("2026-01-15T08:30:00Z"), "london")).toBeNull();
    const summer = [c("2026-07-14T13:00:00Z", 300, 1), c("2026-07-14T14:00:00Z", 50, 40)];
    expect(sessionRange(summer, at("2026-07-15T12:00:00Z"), "newyork")).toMatchObject({
      high: 50,
      low: 40,
      start: at("2026-07-14T13:30:00Z"),
    });
  });
});
