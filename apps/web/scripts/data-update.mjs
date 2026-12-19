#!/usr/bin/env node
/**
 * Brings the local 1-minute replay files (NQ, ES, gold) up to date: reads the last candle of
 * each file, downloads the missing days from Dukascopy's free historical feed with
 * dukascopy-node and appends only newer candles. No account or key is needed.
 *
 *   pnpm data:update                      all files in apps/web/data/replay
 *   pnpm data:update --only XAUUSD        one instrument
 *   pnpm data:update --dir /path/replay   another folder
 *
 * 30-second candles (built from Dukascopy ticks, written to <symbol>-s30.csv; m1 files are
 * never touched by this):
 *
 *   pnpm data:update --tf s30                              continue up to today (new: 30 days)
 *   pnpm data:update --tf s30 --days 90                    new file: the last 90 days
 *   pnpm data:update --tf s30 --from 2024-02-01 --days 30  new file: that window
 *
 * An existing s30 file is only continued after its last candle, one day at a time (--days
 * limits how far); --from applies to new files only.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dir =
  arg("--dir") ?? join(process.env.JOURNAL_DATA_DIR ?? join(here, "..", "data"), "replay");
// the index files were built without volume, gold with it; appends keep each file consistent
const FILES = {
  US100: { file: "US100-m1.csv", instrument: "usatechidxusd", volume: false },
  US500: { file: "US500-m1.csv", instrument: "usa500idxusd", volume: false },
  XAUUSD: { file: "XAUUSD-m1.csv", instrument: "xauusd", volume: true },
};
const only = arg("--only");
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Time of the file's last complete line. */
function lastTime(path) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(4096, size));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    const lines = buf.toString("utf8").trimEnd().split("\n");
    return Number(lines[lines.length - 1].split(",")[0]);
  } finally {
    closeSync(fd);
  }
}

/** One dukascopy-node run; the CSV text, or null (with a message) when it failed. */
function download(symbol, instrument, timeframe, volume, from, to) {
  const out = mkdtempSync(join(tmpdir(), "replay-update-"));
  const run = spawnSync(
    "npx",
    [
      "-y",
      "dukascopy-node@1.50.0",
      "-i",
      instrument,
      "-from",
      from,
      "-to",
      to,
      "-t",
      timeframe,
      "-f",
      "csv",
      ...(volume ? ["-v"] : []),
      "-dir",
      out,
      "-fn",
      symbol,
    ],
    { encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 26 },
  );
  const csv = join(out, `${symbol}.csv`);
  const ok = run.status === 0 && existsSync(csv);
  const text = ok ? readFileSync(csv, "utf8") : null;
  rmSync(out, { recursive: true, force: true }); // tick files are large
  if (!ok)
    console.error(`${symbol}: download failed.\n${(run.stderr || run.stdout || "").slice(-500)}`);
  return text;
}

const DAY = 86_400_000;
const HALF_MINUTE = 30_000;

/** Ticks `[time, price, volume]` in time order -> 30s candles `[time, o, h, l, c, volume]`. */
export function ticksToBars(ticks) {
  const bars = [];
  let bar;
  for (const [time, price, volume] of ticks) {
    const start = Math.floor(time / HALF_MINUTE) * HALF_MINUTE;
    if (!bar || bar[0] !== start) {
      bar = [start, price, price, price, price, volume];
      bars.push(bar);
    } else {
      bar[2] = Math.max(bar[2], price);
      bar[3] = Math.min(bar[3], price);
      bar[4] = price;
      bar[5] += volume;
    }
  }
  return bars;
}

/** Appends 30s candles day by day, so an interrupted run resumes where it stopped. */
function updateSeconds(symbol, { instrument, volume }, from, days) {
  const path = join(dir, `${symbol}-s30.csv`);
  const found = existsSync(path) ? lastTime(path) : NaN;
  let last = Number.isFinite(found) ? found : -Infinity;
  const today = Math.floor(Date.now() / DAY) * DAY;
  const start = Number.isFinite(found)
    ? Math.floor(found / DAY) * DAY
    : (from ?? today - (days ?? 30) * DAY);
  const end = Math.min(days ? start + days * DAY : Infinity, today + DAY);
  if (Number.isFinite(found) && from !== undefined)
    console.log(`${symbol}: ${path} exists, --from ignored (rename the file to start over).`);
  console.log(`${symbol}: 30s candles ${day(start)} → ${day(end)} (from ticks)…`);
  let added = 0;
  for (let at = start; at < end; at += DAY) {
    // bid prices and bid volume, like the m1 files
    const csv = download(symbol, instrument, "tick", volume, day(at), day(at + DAY));
    if (csv === null) {
      process.exitCode = 1;
      break; // going on would leave a hole that is never filled
    }
    const [header, ...rows] = csv.trim().split("\n");
    const names = header.split(",");
    const bid = names.indexOf("bidPrice");
    const size = names.indexOf("bidVolume");
    const ticks = rows.map((row) => {
      const p = row.split(",");
      return [Number(p[0]), Number(p[bid]), volume ? Number(p[size]) : 0];
    });
    // only finished candles, newer than the file's last one
    const fresh = ticksToBars(ticks.filter(([t]) => t >= at && t < at + DAY)).filter(
      ([t]) => t > last && t + HALF_MINUTE <= Date.now(),
    );
    if (!fresh.length) continue;
    if (!existsSync(path)) writeFileSync(path, "time,open,high,low,close,volume\n");
    const lines = fresh.map((b) => [...b.slice(0, 5), Number(b[5].toFixed(5))].join(","));
    appendFileSync(path, `${lines.join("\n")}\n`);
    last = fresh.at(-1)[0];
    added += fresh.length;
    console.log(`${symbol}: ${day(at)} +${fresh.length}`);
  }
  console.log(`${symbol}: +${added} 30s candles in ${path}.`);
}

function updateMinutes() {
  for (const [symbol, { file, instrument, volume }] of Object.entries(FILES)) {
    if (only && only !== symbol) continue;
    const path = join(dir, file);
    if (!existsSync(path)) {
      console.log(`${symbol}: no file at ${path}, skipped.`);
      continue;
    }
    const last = lastTime(path);
    const from = day(last);
    const to = day(Date.now() + 86_400_000);
    console.log(
      `${symbol}: last candle ${new Date(last).toISOString()}, fetching ${from} → ${to}…`,
    );
    const csv = download(symbol, instrument, "m1", volume, from, to);
    if (!csv) continue;
    const fresh = csv
      .split("\n")
      .slice(1)
      .filter((line) => Number(line.split(",")[0]) > last)
      // the file's columns are time,open,high,low,close,volume
      .map((line) => (volume ? line : `${line},0`));
    if (fresh.length) appendFileSync(path, `${fresh.join("\n")}\n`);
    console.log(
      `${symbol}: +${fresh.length} candles${fresh.length ? `, now up to ${new Date(Number(fresh.at(-1).split(",")[0])).toISOString()}` : ""}.`,
    );
  }
}

function main() {
  const timeframe = arg("--tf") ?? arg("--timeframe") ?? "m1";
  if (timeframe === "m1") return updateMinutes();
  const from = arg("--from") === undefined ? undefined : Date.parse(arg("--from"));
  const days = arg("--days") === undefined ? undefined : Number(arg("--days"));
  if (
    timeframe !== "s30" ||
    Number.isNaN(from) ||
    (days !== undefined && !(Number.isInteger(days) && days > 0))
  ) {
    console.error("Use --tf s30 [--only SYMBOL] [--from YYYY-MM-DD] [--days N].");
    process.exitCode = 1;
    return;
  }
  mkdirSync(dir, { recursive: true });
  for (const [symbol, spec] of Object.entries(FILES))
    if (!only || only === symbol) updateSeconds(symbol, spec, from, days);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
