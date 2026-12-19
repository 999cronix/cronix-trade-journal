import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@/db";

/**
 * Replay instruments: 1-minute candles, `time,open,high,low,close,volume`, ascending, in ms UTC.
 * An optional `<symbol>-s30.csv` next to a file holds 30-second candles in the same format.
 */
export const REPLAY_FILES = {
  US100: "US100-m1.csv",
  US500: "US500-m1.csv",
  XAUUSD: "XAUUSD-m1.csv",
} as const;
export type ReplaySymbol = keyof typeof REPLAY_FILES;
export type ReplayInterval = "m1" | "s30";
export const isReplaySymbol = (value: unknown): value is ReplaySymbol =>
  typeof value === "string" && Object.hasOwn(REPLAY_FILES, value);

export type ReplayBar = [
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
];

const CHUNK = 1 << 20;

/**
 * Keeps only usable candles: finite numbers, strictly rising time (no repeats, nothing
 * backwards), high/low enclosing open and close, volume at least 0.
 */
export const cleanReplayBars = (bars: ReplayBar[]): ReplayBar[] => {
  const out: ReplayBar[] = [];
  let previous = -Infinity;
  for (const [time, open, high, low, close, volume] of bars) {
    if (![time, open, high, low, close, volume].every(Number.isFinite) || time <= previous)
      continue;
    previous = time;
    out.push([
      time,
      open,
      Math.max(high, low, open, close),
      Math.min(high, low, open, close),
      close,
      Math.max(0, volume),
    ]);
  }
  return out;
};

/** Time of the first complete line starting at or after `offset`, with that line's start offset. */
const lineAt = (
  fd: number,
  size: number,
  offset: number,
): { start: number; time: number } | null => {
  const buffer = Buffer.alloc(512);
  let start = offset;
  if (offset > 0) {
    // Find the newline that ends the (possibly partial) line containing `offset - 1`.
    const read = readSync(fd, buffer, 0, buffer.length, offset - 1);
    const newline = buffer.subarray(0, read).indexOf(10);
    if (newline < 0) return null;
    start = offset - 1 + newline + 1;
  }
  if (start >= size) return null;
  const read = readSync(fd, buffer, 0, buffer.length, start);
  const comma = buffer.subarray(0, read).indexOf(44);
  if (comma < 0) return null;
  const time = Number(buffer.toString("utf8", 0, comma));
  return Number.isFinite(time) ? { start, time } : null;
};

const open = (symbol: ReplaySymbol, interval: ReplayInterval) => {
  const file = interval === "s30" ? `${symbol}-s30.csv` : REPLAY_FILES[symbol];
  const fd = openSync(join(dataDir(), "replay", file), "r");
  return { fd, size: fstatSync(fd).size };
};

/** First and last candle time of a dataset, or null when the file is missing. */
export const replayRange = (
  symbol: ReplaySymbol,
  interval: ReplayInterval = "m1",
): { from: number; to: number } | null => {
  let fd: number;
  let size: number;
  try {
    ({ fd, size } = open(symbol, interval));
  } catch {
    return null;
  }
  try {
    const first = lineAt(fd, size, 1);
    const tail = Buffer.alloc(512);
    const read = readSync(fd, tail, 0, tail.length, Math.max(0, size - tail.length));
    const lines = tail.toString("utf8", 0, read).trimEnd().split("\n");
    const last = Number(lines[lines.length - 1]!.split(",")[0]);
    return first && Number.isFinite(last) ? { from: first.time, to: last } : null;
  } finally {
    closeSync(fd);
  }
};

/** Candles with from <= time <= to, found by bisecting the file instead of reading all of it. */
export const readReplayBars = (
  symbol: ReplaySymbol,
  from: number,
  to: number,
  interval: ReplayInterval = "m1",
): ReplayBar[] | null => {
  let fd: number;
  let size: number;
  try {
    ({ fd, size } = open(symbol, interval));
  } catch {
    return null;
  }
  try {
    let lo = 0;
    let hi = size;
    while (hi - lo > 4096) {
      const mid = Math.floor((lo + hi) / 2);
      const line = lineAt(fd, size, mid);
      if (!line || line.time >= from) hi = mid;
      else lo = mid;
    }
    const bars: ReplayBar[] = [];
    const chunk = Buffer.alloc(CHUNK);
    let position = lo;
    let carry = "";
    while (position < size) {
      const read = readSync(fd, chunk, 0, CHUNK, position);
      if (read === 0) break;
      position += read;
      const lines = (carry + chunk.toString("utf8", 0, read)).split("\n");
      carry = lines.pop() ?? "";
      for (const line of lines) {
        const p = line.split(",");
        const time = Number(p[0]);
        if (!Number.isFinite(time) || time < from) continue;
        if (time > to) return cleanReplayBars(bars);
        bars.push([time, +p[1]!, +p[2]!, +p[3]!, +p[4]!, +p[5]!]);
      }
    }
    return cleanReplayBars(bars);
  } finally {
    closeSync(fd);
  }
};

/** How far back from the window's end 30s candles replace the 1m ones (keeps the payload small). */
const FINE_SPAN = 20 * 86_400_000;

/**
 * The replay window around `head`: 1m candles, and — when the 30s file covers the head — 30s
 * candles from `fineFrom` on. That part ends where the 30s file ends, so 1m candles never
 * follow 30s candles.
 */
export const readReplayWindow = (
  symbol: ReplaySymbol,
  from: number,
  to: number,
  head: number,
): { coarse: ReplayBar[]; fine: ReplayBar[]; fineFrom: number | null; has30s: boolean } | null => {
  const range = replayRange(symbol, "s30");
  const has30s = range !== null;
  // on a full minute, so the 1m candles before it never overlap
  const start = range ? Math.ceil(Math.max(from, to - FINE_SPAN, range.from) / 60_000) * 60_000 : 0;
  const fineFrom = range && start <= head && head < range.to ? start : null;
  const coarse = readReplayBars(symbol, from, fineFrom === null ? to : fineFrom - 1);
  if (!coarse) return null;
  const fine = fineFrom === null ? [] : (readReplayBars(symbol, fineFrom, to, "s30") ?? []);
  return { coarse, fine, fineFrom, has30s };
};
