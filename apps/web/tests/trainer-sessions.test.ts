import { describe, expect, it } from "vitest";
import { sessionRanges } from "../src/lib/trainer-sessions";

const bar = (iso: string, high: number, low: number) => ({
  timestamp: Date.parse(iso),
  high,
  low,
});

describe("sessionRanges", () => {
  it("finds the NY morning in summer and winter time", () => {
    const summer = sessionRanges([
      bar("2024-07-10T13:25:00Z", 9, 1), // 09:25 NY: before the window
      bar("2024-07-10T13:30:00Z", 10, 5),
      bar("2024-07-10T14:55:00Z", 12, 6),
      bar("2024-07-10T15:00:00Z", 99, 0), // 11:00 NY: window closed
    ]);
    expect(summer).toHaveLength(1);
    expect(summer[0]).toMatchObject({ startIdx: 1, endIdx: 2, hi: 12, lo: 5 });
    expect(summer[0]?.session.name).toBe("NY");

    const winter = sessionRanges([
      bar("2024-01-10T13:30:00Z", 1, 1),
      bar("2024-01-10T14:30:00Z", 3, 2),
    ]);
    expect(winter.map((r) => [r.session.name, r.startIdx])).toEqual([["NY", 1]]);
  });

  it("keeps Asia and London of different days apart", () => {
    const r = sessionRanges([
      bar("2024-03-05T01:00:00Z", 5, 4), // 20:00 NY on the 4th: Asia
      bar("2024-03-05T04:59:00Z", 7, 3), // 23:59 NY: still Asia
      bar("2024-03-05T07:00:00Z", 8, 6), // 02:00 NY on the 5th: London
      bar("2024-03-06T01:00:00Z", 2, 1), // next Asia
    ]);
    expect(r.map((x) => [x.session.name, x.hi, x.lo])).toEqual([
      ["Asia", 7, 3],
      ["London", 8, 6],
      ["Asia", 2, 1],
    ]);
  });
});
