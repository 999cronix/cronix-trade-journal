import { afterAll, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-plan-schema-"));
process.env.JOURNAL_DATA_DIR = scratch;

// The trade_plans table as an existing install has it, before the outlook columns.
const existing = new Database(join(scratch, "journal.db"));
existing.exec(
  `CREATE TABLE trade_plans (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', account_id TEXT, playbook_id TEXT, planned_at TEXT NOT NULL, timeframe TEXT NOT NULL DEFAULT '', entry REAL, stop REAL, target REAL, size REAL, risk_amount REAL, thesis TEXT NOT NULL DEFAULT '', confluences_json TEXT NOT NULL DEFAULT '[]', scenarios_json TEXT NOT NULL DEFAULT '[]', invalidation TEXT NOT NULL DEFAULT '', management TEXT NOT NULL DEFAULT '', emotion TEXT NOT NULL DEFAULT '', checked_json TEXT NOT NULL DEFAULT '[]', market_phase TEXT NOT NULL DEFAULT '', trade_key TEXT, followed_plan INTEGER, review TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
);
existing.exec(
  `INSERT INTO trade_plans (id, symbol, direction, planned_at, target, created_at, updated_at) VALUES ('old1', 'BTCUSDT', 'long', '2026-10-01T10:00:00.000Z', 100, '2026-10-01T10:00:00.000Z', '2026-10-01T10:00:00.000Z')`,
);
existing.close();

const { db } = await import("@/db");

afterAll(() => {
  db.$client.close();
  process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

describe("plan schema upgrade", () => {
  it("adds the outlook columns to an existing trade_plans table", () => {
    const cols = (db.$client.pragma("table_info(trade_plans)") as { name: string }[]).map(
      (c) => c.name,
    );
    for (const name of [
      "title",
      "horizon",
      "setup_type",
      "indicators",
      "targets_json",
      "steps_json",
      "mind_json",
      "mind_skip",
      "outcome_reason",
      "context",
      "trigger",
      "what_happened",
      "range_high",
      "range_low",
      "range_tf",
      "levels_json",
      "reactions_json",
      "order_type",
      "activation",
      "alerts_set",
      "cvd_read",
    ])
      expect(cols).toContain(name);
  });

  it("reads an old row with defaults for the new columns", () => {
    const row = db.$client.prepare("SELECT * FROM trade_plans WHERE id = 'old1'").get() as Record<
      string,
      unknown
    >;
    expect(row.horizon).toBe("daily");
    expect(row.targets_json).toBe("[]");
    expect(row.mind_json).toBe("{}");
    expect(row.target).toBe(100);
  });

  it("creates the asset_outlooks and market_events tables", () => {
    const tables = (
      db.$client.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["asset_outlooks", "market_events"]));
  });
});
