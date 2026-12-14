import { describe, it, expect } from "vitest";
import { dropClosedMarketBars } from "@/lib/replay-clean";

const real = (t: number, price: number) => [t, price, price + 2, price - 2, price + 1, 0];
const flat = (t: number, price: number) => [t, price, price, price, price, 0];

describe("dropClosedMarketBars", () => {
  it("removes the flat padding of a closed market so the opening gap sits next to the last candle", () => {
    const bars = [
      real(0, 100),
      real(1, 101),
      ...Array.from({ length: 105 }, (_, i) => flat(2 + i, 102)), // daily break
      real(107, 110), // opening gap up
    ];
    const cleaned = dropClosedMarketBars(bars);
    expect(cleaned.map((b) => b[0])).toEqual([0, 1, 107]);
  });

  it("keeps isolated flat candles, which can occur in quiet trading", () => {
    const bars = [real(0, 100), flat(1, 101), flat(2, 101), real(3, 102)];
    expect(dropClosedMarketBars(bars)).toEqual(bars);
  });

  it("drops a padding run at the very end and handles empty input", () => {
    const bars = [real(0, 100), ...Array.from({ length: 6 }, (_, i) => flat(1 + i, 101))];
    expect(dropClosedMarketBars(bars)).toEqual([real(0, 100)]);
    expect(dropClosedMarketBars([])).toEqual([]);
  });
});
