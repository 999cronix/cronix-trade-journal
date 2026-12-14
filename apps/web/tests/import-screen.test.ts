import { describe, it, expect } from "vitest";
import { screenRows, type ManualFill, type ScreenRow } from "@/lib/import-screen";

const row = (executedAt: string, over: Partial<ScreenRow> = {}): ScreenRow => ({
  side: "buy",
  quantity: 1.6,
  price: 30512.2,
  executedAt,
  ...over,
});
const hash = (r: ScreenRow) => `${r.side}|${r.quantity}|${r.price}|${r.executedAt}`;
const none = { watermark: null, hashes: new Set<string>(), manual: [], hash };

describe("screenRows", () => {
  it("drops rows before the watermark and keeps the watermark instant for the hash check", () => {
    const rows = [
      row("2026-09-22T13:00:00.000Z"),
      row("2026-09-24T13:30:00.000Z"),
      row("2026-09-24T13:30:00.000Z", { price: 1 }),
      row("2026-09-24T14:00:00.000Z"),
    ];
    const known = new Set([hash(rows[1]!)]);
    const r = screenRows(rows, { ...none, watermark: "2026-09-24T13:30:00.000Z", hashes: known });
    expect(r.beforeWatermark).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.fresh.map((x) => x.price)).toEqual([1, 30512.2]);
  });

  it("lets a hand-typed fill win: other symbol name, minute-rounded time, rounded price", () => {
    const manual: ManualFill = {
      id: "m1",
      symbol: "NQ",
      side: "buy",
      quantity: 1.6,
      price: 30510,
      executedAt: "2026-09-22T13:32:00.000Z",
    };
    const r = screenRows([row("2026-09-22T13:31:02.000Z"), row("2026-09-22T13:31:05.000Z")], {
      ...none,
      manual: [manual],
    });
    // one hand entry covers one fill only
    expect(r.manualMatches).toHaveLength(1);
    expect(r.fresh).toHaveLength(1);
  });

  it("does not match a different side, size, price or time", () => {
    const manual: ManualFill = {
      id: "m1",
      symbol: "XAU",
      side: "buy",
      quantity: 5,
      price: 4307,
      executedAt: "2026-09-22T08:44:00.000Z",
    };
    const base = { quantity: 5, price: 4307.13 };
    const cases = [
      row("2026-09-22T08:39:06.000Z", { ...base, side: "sell" }),
      row("2026-09-22T08:39:06.000Z", { ...base, quantity: 3 }),
      row("2026-09-22T08:39:06.000Z", { ...base, price: 4330 }),
      row("2026-09-22T09:10:00.000Z", base),
    ];
    for (const c of cases)
      expect(screenRows([c], { ...none, manual: [manual] }).manualMatches).toHaveLength(0);
    expect(
      screenRows([row("2026-09-22T08:39:06.000Z", base)], { ...none, manual: [manual] })
        .manualMatches,
    ).toHaveLength(1);
  });
});
