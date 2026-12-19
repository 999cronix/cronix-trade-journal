import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  aggregateUpTo,
  barsPerStep,
  barDuration,
  chartBars,
  revealedCount,
  timeframesAbove,
  type Bar,
} from "@/lib/trainer-bars";

const T = Date.UTC(2024, 2, 5, 10, 0);
const bar = (timestamp: number, o: number, h: number, l: number, c: number, v = 1): Bar => ({
  timestamp,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: v,
});

describe("30s aggregation", () => {
  const pair = [bar(T, 10, 12, 9, 11, 2), bar(T + 30_000, 11, 15, 8, 14, 3)];

  it("rolls two 30s candles into exactly one 1m candle", () => {
    expect(chartBars(pair, "1m", T)).toEqual([bar(T, 10, 15, 8, 14, 5)]);
  });
  it("shows no future: after the first 30s candle the 1m and 5m candle hold only that", () => {
    expect(aggregateUpTo(pair, T, "1m", 30_000)).toEqual([bar(T, 10, 12, 9, 11, 2)]);
    expect(aggregateUpTo(pair, T, "5m", 30_000)).toEqual([bar(T, 10, 12, 9, 11, 2)]);
  });
  it("draws only real 30s candles on the 30s chart, never the older 1m history", () => {
    const mixed = [bar(T - 60_000, 1, 2, 1, 2), ...pair];
    expect(chartBars(mixed, "30s", T)).toEqual(pair);
    expect(chartBars(mixed, "30s", null)).toEqual([]);
    expect(chartBars(mixed, "1m", T).map((b) => b.timestamp)).toEqual([T - 60_000, T]);
  });
  it("leaves 1m data untouched without 30s data", () => {
    const m1 = [bar(T, 1, 2, 1, 2)];
    expect(chartBars(m1, "1m", null)).toBe(m1);
  });
  it("counts raw candles per replay step", () => {
    expect(barsPerStep("5m", false, 60_000)).toBe(5);
    expect(barsPerStep("5m", true, 60_000)).toBe(1);
    expect(barsPerStep("30s", false, 30_000)).toBe(1);
    expect(barsPerStep("30s", true, 30_000)).toBe(2);
    expect(barsPerStep("5m", false, 30_000)).toBe(10);
  });
  it("reveals only candles that have closed by the replay head", () => {
    expect(barDuration(T - 60_000, T)).toBe(60_000);
    expect(barDuration(T, T)).toBe(30_000);
    expect(barDuration(T, null)).toBe(60_000);
    // head = 10:00:30: the 30s candle is known, a 1m candle of another market is not
    const m1 = [bar(T - 60_000, 1, 1, 1, 1), bar(T, 1, 1, 1, 1)];
    expect(revealedCount(m1, T + 30_000, null)).toBe(1);
    expect(revealedCount(pair, T + 30_000, T)).toBe(1);
    expect(revealedCount(pair, T + 60_000, T)).toBe(2);
  });
  it("offers 1m next to a 30s main chart", () => {
    expect(timeframesAbove("30s")[0]).toBe("1m");
    expect(timeframesAbove("1m")[0]).toBe("5m");
  });
});

describe("replay reader with s30 files", () => {
  const dir = mkdtempSync(join(tmpdir(), "replay30-"));
  const rows = (from: number, n: number, step: number) =>
    "time,open,high,low,close,volume\n" +
    Array.from(
      { length: n },
      (_, i) => `${from + i * step},${i + 1},${i + 2},${i},${i + 1},1`,
    ).join("\n") +
    "\n";
  let GET: (request: Request) => Response | Promise<Response>;
  const get = async (query: string) =>
    (await GET(new Request(`http://localhost/api/replay?${query}`))).json();

  beforeAll(async () => {
    process.env.JOURNAL_DATA_DIR = dir;
    mkdirSync(join(dir, "replay"), { recursive: true });
    // m1: one hour from 09:00, s30: ten minutes from 09:50
    for (const s of ["US100", "US500"])
      writeFileSync(join(dir, "replay", `${s}-m1.csv`), rows(T - 3_600_000, 120, 60_000));
    writeFileSync(join(dir, "replay", "US100-s30.csv"), rows(T - 600_000, 40, 30_000));
    GET = (await import("@/app/api/replay/route")).GET as typeof GET;
  });

  it("reports whether 30s data exists", async () => {
    expect((await get("symbol=US100")).has30s).toBe(true);
    expect((await get("symbol=US500")).has30s).toBe(false);
  });
  it("joins 1m history with 30s candles around the head, without overlap", async () => {
    const d = await get(`symbol=US100&to=${T + 3_600_000}&days=1&head=${T}`);
    expect(d.fineFrom).toBe(T - 600_000);
    const times: number[] = d.bars.map((b: number[]) => b[0]);
    expect(times.filter((t) => t < d.fineFrom).at(-1)).toBe(T - 660_000);
    // the window ends where the 30s file ends: never 30s first and 1m candles after it
    expect(times.at(-1)).toBe(T - 600_000 + 39 * 30_000);
    expect(times.slice(-40).every((t, i) => t === d.fineFrom + i * 30_000)).toBe(true);
  });
  it("stays on plain 1m data when the head is not covered or there is no file", async () => {
    const plain = await get(`symbol=US100&to=${T + 3_600_000}&days=1`);
    for (const q of [
      `symbol=US100&to=${T + 3_600_000}&days=1&head=${T - 1_200_000}`,
      `symbol=US100&to=${T + 3_600_000}&days=1&head=${T + 3_000_000}`,
    ]) {
      const d = await get(q);
      expect(d.fineFrom).toBeNull();
      expect(d.bars).toEqual(plain.bars);
    }
    const es = await get(`symbol=US500&to=${T + 3_600_000}&days=1&head=${T}`);
    expect(es).toMatchObject({ has30s: false, fineFrom: null });
    expect(es.bars).toEqual(plain.bars);
  });
});
