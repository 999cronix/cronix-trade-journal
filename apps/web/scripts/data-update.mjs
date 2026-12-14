#!/usr/bin/env node
/**
 * Brings the local 1-minute replay files (NQ, ES, gold) up to date: reads the last candle of
 * each file, downloads the missing days from Dukascopy's free historical feed with
 * dukascopy-node and appends only newer candles. No account or key is needed.
 *
 *   pnpm data:update                      all files in apps/web/data/replay
 *   pnpm data:update --only XAUUSD        one instrument
 *   pnpm data:update --dir /path/replay   another folder
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
  const out = mkdtempSync(join(tmpdir(), "replay-update-"));
  console.log(`${symbol}: last candle ${new Date(last).toISOString()}, fetching ${from} → ${to}…`);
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
      "m1",
      "-f",
      "csv",
      ...(volume ? ["-v"] : []),
      "-dir",
      out,
      "-fn",
      symbol,
    ],
    { encoding: "utf8", timeout: 900_000 },
  );
  const csv = join(out, `${symbol}.csv`);
  if (run.status !== 0 || !existsSync(csv)) {
    console.error(`${symbol}: download failed.\n${(run.stderr || run.stdout || "").slice(-500)}`);
    continue;
  }
  const fresh = readFileSync(csv, "utf8")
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
