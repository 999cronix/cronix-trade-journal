import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@/db";

/** Replay instruments: 1-minute candles, `time,open,high,low,close,volume`, ascending, in ms UTC. */
export const REPLAY_FILES = {
  US100: "US100-m1.csv",
  US500: "US500-m1.csv",
  XAUUSD: "XAUUSD-m1.csv",
} as const;
export type ReplaySymbol = keyof typeof REPLAY_FILES;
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

const open = (symbol: ReplaySymbol) => {
  const fd = openSync(join(dataDir(), "replay", REPLAY_FILES[symbol]), "r");
  return { fd, size: fstatSync(fd).size };
};

/** First and last candle time of a dataset, or null when the file is missing. */
export const replayRange = (symbol: ReplaySymbol): { from: number; to: number } | null => {
  let fd: number;
  let size: number;
  try {
    ({ fd, size } = open(symbol));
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
): ReplayBar[] | null => {
  let fd: number;
  let size: number;
  try {
    ({ fd, size } = open(symbol));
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
