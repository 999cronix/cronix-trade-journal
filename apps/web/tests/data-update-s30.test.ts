import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ticksToBars } from "../scripts/data-update.mjs";

const T = Date.UTC(2024, 2, 5);

describe("ticksToBars", () => {
  it("builds 30s candles from ticks and leaves empty half minutes out", () => {
    expect(
      ticksToBars([
        [T + 1_000, 10, 1],
        [T + 2_000, 12, 2],
        [T + 29_999, 9, 1],
        [T + 30_000, 11, 1],
        [T + 95_000, 13, 1],
      ]),
    ).toEqual([
      [T, 10, 12, 9, 9, 4],
      [T + 30_000, 11, 11, 11, 11, 1],
      [T + 90_000, 13, 13, 13, 13, 1],
    ]);
  });
});

// The downloader is run against a stand-in for `npx dukascopy-node`: no network.
describe("data-update --tf s30", () => {
  const bin = mkdtempSync(join(tmpdir(), "fake-npx-"));
  writeFileSync(
    join(bin, "npx"),
    `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const a = process.argv.slice(2);
const arg = (n) => a[a.indexOf(n) + 1];
if (arg("-from") === process.env.FAIL_DAY) process.exit(1);
const day = Date.parse(arg("-from"));
const rows = [0, 10, 40].map((s) => [day + s * 1000, 101, 100 + s, 1, 2].join(","));
writeFileSync(join(arg("-dir"), arg("-fn") + ".csv"),
  "timestamp,askPrice,bidPrice,askVolume,bidVolume\\n" + rows.join("\\n") + "\\n");
`,
  );
  chmodSync(join(bin, "npx"), 0o755);
  const run = (dir: string, extra: string[], env: Record<string, string> = {}) =>
    spawnSync(
      process.execPath,
      [join(__dirname, "../scripts/data-update.mjs"), "--tf", "s30", "--dir", dir, ...extra],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...env } },
    );
  const times = (path: string) =>
    readFileSync(path, "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((l) => Number(l.split(",")[0]));
  const DAY = 86_400_000;
  const two = (t: number) => [t, t + 30_000];

  it("creates a short window, then continues from the last candle; m1 files stay", () => {
    const dir = mkdtempSync(join(tmpdir(), "s30-"));
    writeFileSync(join(dir, "XAUUSD-m1.csv"), "keep\n");
    const args = ["--only", "XAUUSD", "--days", "2"];
    expect(run(dir, [...args, "--from", "2024-03-05"]).status).toBe(0);
    const file = join(dir, "XAUUSD-s30.csv");
    expect(readFileSync(file, "utf8").split("\n").slice(0, 2)).toEqual([
      "time,open,high,low,close,volume",
      `${T},100,110,100,110,4`,
    ]);
    expect(times(file)).toEqual([...two(T), ...two(T + DAY)]);
    run(dir, args);
    expect(times(file)).toEqual([...two(T), ...two(T + DAY), ...two(T + 2 * DAY)]);
    expect(readFileSync(join(dir, "XAUUSD-m1.csv"), "utf8")).toBe("keep\n");
    expect(existsSync(join(dir, "US100-s30.csv"))).toBe(false);
  });
  it("stops at a failed day instead of leaving a hole", () => {
    const dir = mkdtempSync(join(tmpdir(), "s30-"));
    const result = run(dir, ["--only", "US100", "--from", "2024-03-05", "--days", "3"], {
      FAIL_DAY: "2024-03-06",
    });
    expect(result.status).toBe(1);
    // index files carry no volume, like their m1 files
    expect(times(join(dir, "US100-s30.csv"))).toEqual(two(T));
    expect(readFileSync(join(dir, "US100-s30.csv"), "utf8")).toContain(",0\n");
  });
  it("rejects a malformed start date", () => {
    expect(run(mkdtempSync(join(tmpdir(), "s30-")), ["--from", "gestern"]).status).toBe(1);
  });
});
