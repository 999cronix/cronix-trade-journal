import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { SCHEMA_VERSION as CURRENT_SCHEMA } from "../src/db";

/**
 * SQLite persistence: lazy open, versioned locked migration, parallel start, backup/restore.
 * Every test uses its own temporary JOURNAL_DATA_DIR; the real journal is never opened.
 */

// Schema of an old journal (commit 254eecd, before upload_id / plan / outlook columns) and of
// main before PKG-03 (the state a real journal has today), both as sqlite_master statements.
const OLD_SCHEMA: string[] = [
  "CREATE TABLE accounts (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  broker TEXT NOT NULL DEFAULT '',\n  kind TEXT NOT NULL,\n  currency TEXT NOT NULL DEFAULT 'USD',\n  initial_balance REAL NOT NULL DEFAULT 0,\n  profit_calc_method TEXT NOT NULL DEFAULT 'fifo',\n  credentials_enc TEXT,\n  auto_sync INTEGER NOT NULL DEFAULT 0,\n  last_sync_at TEXT,\n  snapshot_json TEXT,\n  archived_at TEXT,\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE attachments (id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE backtest_sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL, contract TEXT NOT NULL, start_balance REAL NOT NULL, leverage REAL NOT NULL DEFAULT 20, risk_pct REAL NOT NULL DEFAULT 1, start_at INTEGER NOT NULL, cursor_at INTEGER, timeframe TEXT NOT NULL DEFAULT '5m', notes TEXT NOT NULL DEFAULT '', challenge_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE backtest_trades (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES backtest_sessions(id) ON DELETE CASCADE, contract TEXT NOT NULL, direction TEXT NOT NULL, order_type TEXT NOT NULL, contracts INTEGER NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL, target REAL, exit REAL NOT NULL, entry_at INTEGER NOT NULL, exit_at INTEGER NOT NULL, exit_reason TEXT NOT NULL, pnl REAL NOT NULL, commission REAL NOT NULL, r REAL NOT NULL, mfe_r REAL NOT NULL, mae_r REAL NOT NULL, timeframe TEXT NOT NULL, playbook_id TEXT, bias TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', mistakes TEXT NOT NULL DEFAULT '', learnings TEXT NOT NULL DEFAULT '', thoughts TEXT NOT NULL DEFAULT '', emotion TEXT, followed_plan INTEGER, exits_json TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE executions (\n  id TEXT PRIMARY KEY,\n  account_id TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  side TEXT NOT NULL,\n  quantity REAL NOT NULL,\n  price REAL NOT NULL,\n  fee REAL NOT NULL DEFAULT 0,\n  executed_at TEXT NOT NULL,\n  asset_class TEXT,\n  source TEXT NOT NULL,\n  import_metadata_json TEXT,\n  content_hash TEXT NOT NULL,\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE folders (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  kind TEXT NOT NULL DEFAULT 'user',\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE import_batches (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, fingerprint TEXT NOT NULL, raw_hash TEXT NOT NULL, time_zone TEXT NOT NULL,\n source_ids_json TEXT NOT NULL, from_time TEXT NOT NULL, to_time TEXT NOT NULL,\n snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  "CREATE TABLE import_source_aliases (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, alias_key TEXT NOT NULL,\n source_id TEXT NOT NULL REFERENCES import_sources(id) ON DELETE CASCADE\n)",
  "CREATE TABLE import_sources (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  'CREATE TABLE import_uploads (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, file_name TEXT NOT NULL, format TEXT NOT NULL, inserted INTEGER NOT NULL, duplicates INTEGER NOT NULL, before_watermark INTEGER NOT NULL, manual_matches INTEGER NOT NULL, watermark TEXT, from_time TEXT, to_time TEXT, replaced_json TEXT NOT NULL DEFAULT \'{"executions":[],"trades":[]}\', created_at TEXT NOT NULL)',
  "CREATE TABLE journal_days (\n  date TEXT PRIMARY KEY,\n  note TEXT NOT NULL DEFAULT '',\n  updated_at TEXT NOT NULL\n)",
  "CREATE TABLE market_csv_datasets (\n id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL,\n resolution TEXT NOT NULL, currency TEXT NOT NULL, price_basis TEXT NOT NULL,\n bars_json TEXT NOT NULL, imported_at TEXT NOT NULL,\n bar_count INTEGER NOT NULL, first_time INTEGER NOT NULL, last_time INTEGER NOT NULL\n)",
  "CREATE TABLE missed_trades (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, observed_at TEXT NOT NULL, playbook_id TEXT, entry REAL, stop REAL, target REAL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, archived_at TEXT)",
  "CREATE TABLE note_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL)",
  "CREATE TABLE notes (\n  id TEXT PRIMARY KEY,\n  folder_id TEXT NOT NULL,\n  title TEXT NOT NULL DEFAULT '',\n  content TEXT NOT NULL DEFAULT '',\n  tags_json TEXT,\n  trade_key TEXT,\n  day_date TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n)",
  "CREATE TABLE playbooks (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  rules_json TEXT NOT NULL DEFAULT '[]',\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE progress_checks (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, date TEXT NOT NULL, done INTEGER NOT NULL)",
  "CREATE TABLE progress_rules (id TEXT PRIMARY KEY, title TEXT NOT NULL, stage TEXT NOT NULL, weekdays_json TEXT NOT NULL, created_at TEXT NOT NULL, archived_at TEXT)",
  "CREATE TABLE prop_accounts (\n id TEXT PRIMARY KEY, firm TEXT NOT NULL, name TEXT NOT NULL, program TEXT NOT NULL,\n status TEXT NOT NULL, currency TEXT NOT NULL, size_minor INTEGER, parent_id TEXT REFERENCES prop_accounts(id),\n journal_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,\n opened_on TEXT NOT NULL, closed_on TEXT, renewal_on TEXT, renewal_minor INTEGER, notes TEXT NOT NULL DEFAULT '',\n archived INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_audit (\n id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT,\n after_json TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_entries (\n id TEXT PRIMARY KEY, account_id TEXT REFERENCES prop_accounts(id), firm TEXT NOT NULL, kind TEXT NOT NULL,\n category TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, split_bps INTEGER NOT NULL,\n fee_minor INTEGER NOT NULL, occurred_on TEXT NOT NULL, due_on TEXT, status TEXT NOT NULL,\n parent_id TEXT REFERENCES prop_entries(id), reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',\n voided INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_receipts (\n id TEXT PRIMARY KEY, payout_id TEXT NOT NULL REFERENCES prop_entries(id), kind TEXT NOT NULL, amount_minor INTEGER NOT NULL,\n occurred_on TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',\n voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL\n)",
  "CREATE TABLE settings (\n  key TEXT PRIMARY KEY,\n  value TEXT NOT NULL\n)",
  "CREATE TABLE trade_excursions (\n  trade_key TEXT PRIMARY KEY REFERENCES trades(key) ON DELETE CASCADE,\n  fingerprint TEXT NOT NULL,\n  provider TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  resolution TEXT NOT NULL,\n  fetched_at TEXT NOT NULL,\n  estimate_json TEXT NOT NULL\n)",
  "CREATE TABLE trade_plans (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', account_id TEXT, playbook_id TEXT, planned_at TEXT NOT NULL, timeframe TEXT NOT NULL DEFAULT '', entry REAL, stop REAL, target REAL, size REAL, risk_amount REAL, thesis TEXT NOT NULL DEFAULT '', confluences_json TEXT NOT NULL DEFAULT '[]', scenarios_json TEXT NOT NULL DEFAULT '[]', invalidation TEXT NOT NULL DEFAULT '', management TEXT NOT NULL DEFAULT '', emotion TEXT NOT NULL DEFAULT '', checked_json TEXT NOT NULL DEFAULT '[]', market_phase TEXT NOT NULL DEFAULT '', trade_key TEXT, followed_plan INTEGER, review TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE trade_rule_checks (id TEXT PRIMARY KEY, trade_key TEXT NOT NULL, playbook_id TEXT NOT NULL, rule TEXT NOT NULL, followed INTEGER NOT NULL)",
  "CREATE TABLE trades (\n  key TEXT PRIMARY KEY,\n  account_id TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  asset_class TEXT,\n  direction TEXT NOT NULL,\n  status TEXT NOT NULL,\n  opened_at TEXT NOT NULL,\n  closed_at TEXT,\n  quantity REAL NOT NULL,\n  open_quantity REAL NOT NULL,\n  avg_entry REAL NOT NULL,\n  avg_exit REAL,\n  gross_pnl REAL NOT NULL,\n  fees REAL NOT NULL,\n  net_pnl REAL NOT NULL,\n  execution_count INTEGER NOT NULL,\n  execution_ids_json TEXT NOT NULL,\n  exits_json TEXT NOT NULL,\n  duration_ms INTEGER,\n  notes TEXT,\n  tags_json TEXT,\n  mistakes_json TEXT,\n  playbook_id TEXT,\n  rating INTEGER,\n  stop_loss REAL,\n  profit_target REAL,\n  reviewed_at TEXT\n)",
  "CREATE INDEX attachments_owner ON attachments(owner_type, owner_id)",
  "CREATE INDEX backtest_trades_session ON backtest_trades(session_id, exit_at)",
  "CREATE UNIQUE INDEX executions_account_hash ON executions (account_id, content_hash)",
  "CREATE INDEX executions_account_symbol ON executions (account_id, symbol)",
  "CREATE UNIQUE INDEX import_batch_unique ON import_batches(account_id, format, fingerprint)",
  "CREATE UNIQUE INDEX import_source_alias_unique ON import_source_aliases(account_id, format, alias_key)",
  "CREATE INDEX import_uploads_account ON import_uploads(account_id, created_at)",
  "CREATE INDEX market_csv_symbol_resolution ON market_csv_datasets(symbol, resolution)",
  "CREATE INDEX notes_folder ON notes (folder_id)",
  "CREATE INDEX progress_checks_date ON progress_checks(date)",
  "CREATE INDEX prop_audit_entity ON prop_audit(entity_type, entity_id)",
  "CREATE INDEX prop_entries_account_date ON prop_entries(account_id, occurred_on)",
  "CREATE INDEX prop_entries_date ON prop_entries(occurred_on)",
  "CREATE INDEX prop_receipts_payout ON prop_receipts(payout_id)",
  "CREATE INDEX trade_plans_planned ON trade_plans(planned_at)",
  "CREATE INDEX trade_rule_checks_trade ON trade_rule_checks(trade_key)",
  "CREATE INDEX trades_account_closed ON trades (account_id, closed_at)",
  "CREATE INDEX trades_account_opened ON trades (account_id, opened_at)",
  "CREATE INDEX trades_opened ON trades (opened_at)",
  "CREATE INDEX trades_symbol ON trades (symbol)",
];
const MAIN_SCHEMA: string[] = [
  "CREATE TABLE accounts (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  broker TEXT NOT NULL DEFAULT '',\n  kind TEXT NOT NULL,\n  currency TEXT NOT NULL DEFAULT 'USD',\n  initial_balance REAL NOT NULL DEFAULT 0,\n  profit_calc_method TEXT NOT NULL DEFAULT 'fifo',\n  credentials_enc TEXT,\n  auto_sync INTEGER NOT NULL DEFAULT 0,\n  last_sync_at TEXT,\n  snapshot_json TEXT,\n  archived_at TEXT,\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE asset_outlooks (id TEXT PRIMARY KEY, asset TEXT NOT NULL, horizon TEXT NOT NULL, period TEXT NOT NULL, context TEXT NOT NULL DEFAULT '', market_phase TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE attachments (id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE backtest_sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL, contract TEXT NOT NULL, start_balance REAL NOT NULL, leverage REAL NOT NULL DEFAULT 20, risk_pct REAL NOT NULL DEFAULT 1, start_at INTEGER NOT NULL, cursor_at INTEGER, timeframe TEXT NOT NULL DEFAULT '5m', notes TEXT NOT NULL DEFAULT '', challenge_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE backtest_trades (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES backtest_sessions(id) ON DELETE CASCADE, contract TEXT NOT NULL, direction TEXT NOT NULL, order_type TEXT NOT NULL, contracts INTEGER NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL, target REAL, exit REAL NOT NULL, entry_at INTEGER NOT NULL, exit_at INTEGER NOT NULL, exit_reason TEXT NOT NULL, pnl REAL NOT NULL, commission REAL NOT NULL, r REAL NOT NULL, mfe_r REAL NOT NULL, mae_r REAL NOT NULL, timeframe TEXT NOT NULL, playbook_id TEXT, bias TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', mistakes TEXT NOT NULL DEFAULT '', learnings TEXT NOT NULL DEFAULT '', thoughts TEXT NOT NULL DEFAULT '', emotion TEXT, followed_plan INTEGER, exits_json TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE executions (\n  id TEXT PRIMARY KEY,\n  account_id TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  side TEXT NOT NULL,\n  quantity REAL NOT NULL,\n  price REAL NOT NULL,\n  fee REAL NOT NULL DEFAULT 0,\n  executed_at TEXT NOT NULL,\n  asset_class TEXT,\n  source TEXT NOT NULL,\n  import_metadata_json TEXT,\n  content_hash TEXT NOT NULL,\n  created_at TEXT NOT NULL\n, upload_id TEXT)",
  "CREATE TABLE folders (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  kind TEXT NOT NULL DEFAULT 'user',\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE import_batches (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, fingerprint TEXT NOT NULL, raw_hash TEXT NOT NULL, time_zone TEXT NOT NULL,\n source_ids_json TEXT NOT NULL, from_time TEXT NOT NULL, to_time TEXT NOT NULL,\n snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  "CREATE TABLE import_source_aliases (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, alias_key TEXT NOT NULL,\n source_id TEXT NOT NULL REFERENCES import_sources(id) ON DELETE CASCADE\n)",
  "CREATE TABLE import_sources (\n id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,\n format TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  'CREATE TABLE import_uploads (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, file_name TEXT NOT NULL, format TEXT NOT NULL, inserted INTEGER NOT NULL, duplicates INTEGER NOT NULL, before_watermark INTEGER NOT NULL, manual_matches INTEGER NOT NULL, watermark TEXT, from_time TEXT, to_time TEXT, replaced_json TEXT NOT NULL DEFAULT \'{"executions":[],"trades":[]}\', created_at TEXT NOT NULL)',
  "CREATE TABLE journal_days (\n  date TEXT PRIMARY KEY,\n  note TEXT NOT NULL DEFAULT '',\n  updated_at TEXT NOT NULL\n)",
  "CREATE TABLE market_csv_datasets (\n id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL,\n resolution TEXT NOT NULL, currency TEXT NOT NULL, price_basis TEXT NOT NULL,\n bars_json TEXT NOT NULL, imported_at TEXT NOT NULL,\n bar_count INTEGER NOT NULL, first_time INTEGER NOT NULL, last_time INTEGER NOT NULL\n)",
  "CREATE TABLE market_events (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, expectation TEXT NOT NULL DEFAULT '', reaction TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE missed_trades (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, observed_at TEXT NOT NULL, playbook_id TEXT, entry REAL, stop REAL, target REAL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, archived_at TEXT)",
  "CREATE TABLE news_weeks (week_start TEXT PRIMARY KEY, types_json TEXT NOT NULL, events_json TEXT NOT NULL, fetched_at TEXT NOT NULL)",
  "CREATE TABLE note_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL)",
  "CREATE TABLE notes (\n  id TEXT PRIMARY KEY,\n  folder_id TEXT NOT NULL,\n  title TEXT NOT NULL DEFAULT '',\n  content TEXT NOT NULL DEFAULT '',\n  tags_json TEXT,\n  trade_key TEXT,\n  day_date TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n)",
  "CREATE TABLE playbooks (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  rules_json TEXT NOT NULL DEFAULT '[]',\n  created_at TEXT NOT NULL\n)",
  "CREATE TABLE progress_checks (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, date TEXT NOT NULL, done INTEGER NOT NULL)",
  "CREATE TABLE progress_rules (id TEXT PRIMARY KEY, title TEXT NOT NULL, stage TEXT NOT NULL, weekdays_json TEXT NOT NULL, created_at TEXT NOT NULL, archived_at TEXT)",
  "CREATE TABLE prop_accounts (\n id TEXT PRIMARY KEY, firm TEXT NOT NULL, name TEXT NOT NULL, program TEXT NOT NULL,\n status TEXT NOT NULL, currency TEXT NOT NULL, size_minor INTEGER, parent_id TEXT REFERENCES prop_accounts(id),\n journal_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,\n opened_on TEXT NOT NULL, closed_on TEXT, renewal_on TEXT, renewal_minor INTEGER, notes TEXT NOT NULL DEFAULT '',\n archived INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_audit (\n id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT,\n after_json TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_entries (\n id TEXT PRIMARY KEY, account_id TEXT REFERENCES prop_accounts(id), firm TEXT NOT NULL, kind TEXT NOT NULL,\n category TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, split_bps INTEGER NOT NULL,\n fee_minor INTEGER NOT NULL, occurred_on TEXT NOT NULL, due_on TEXT, status TEXT NOT NULL,\n parent_id TEXT REFERENCES prop_entries(id), reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',\n voided INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL\n)",
  "CREATE TABLE prop_receipts (\n id TEXT PRIMARY KEY, payout_id TEXT NOT NULL REFERENCES prop_entries(id), kind TEXT NOT NULL, amount_minor INTEGER NOT NULL,\n occurred_on TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',\n voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL\n)",
  "CREATE TABLE session_routines (date TEXT PRIMARY KEY, bias TEXT NOT NULL DEFAULT '', levels TEXT NOT NULL DEFAULT '', max_trades INTEGER, phase TEXT NOT NULL DEFAULT '', followed INTEGER, emotion TEXT NOT NULL DEFAULT '', tomorrow TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)",
  "CREATE TABLE settings (\n  key TEXT PRIMARY KEY,\n  value TEXT NOT NULL\n)",
  "CREATE TABLE trade_excursions (\n  trade_key TEXT PRIMARY KEY REFERENCES trades(key) ON DELETE CASCADE,\n  fingerprint TEXT NOT NULL,\n  provider TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  resolution TEXT NOT NULL,\n  fetched_at TEXT NOT NULL,\n  estimate_json TEXT NOT NULL\n)",
  "CREATE TABLE trade_plans (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', account_id TEXT, playbook_id TEXT, planned_at TEXT NOT NULL, timeframe TEXT NOT NULL DEFAULT '', entry REAL, stop REAL, target REAL, size REAL, risk_amount REAL, thesis TEXT NOT NULL DEFAULT '', confluences_json TEXT NOT NULL DEFAULT '[]', scenarios_json TEXT NOT NULL DEFAULT '[]', invalidation TEXT NOT NULL DEFAULT '', management TEXT NOT NULL DEFAULT '', emotion TEXT NOT NULL DEFAULT '', checked_json TEXT NOT NULL DEFAULT '[]', market_phase TEXT NOT NULL DEFAULT '', trade_key TEXT, followed_plan INTEGER, review TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', horizon TEXT NOT NULL DEFAULT 'daily', setup_type TEXT NOT NULL DEFAULT '', indicators TEXT NOT NULL DEFAULT '', targets_json TEXT NOT NULL DEFAULT '[]', steps_json TEXT NOT NULL DEFAULT '[]', mind_json TEXT NOT NULL DEFAULT '{}', mind_skip TEXT NOT NULL DEFAULT '', outcome_reason TEXT NOT NULL DEFAULT '', ready_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE trade_rule_checks (id TEXT PRIMARY KEY, trade_key TEXT NOT NULL, playbook_id TEXT NOT NULL, rule TEXT NOT NULL, followed INTEGER NOT NULL)",
  "CREATE TABLE trades (\n  key TEXT PRIMARY KEY,\n  account_id TEXT NOT NULL,\n  symbol TEXT NOT NULL,\n  asset_class TEXT,\n  direction TEXT NOT NULL,\n  status TEXT NOT NULL,\n  opened_at TEXT NOT NULL,\n  closed_at TEXT,\n  quantity REAL NOT NULL,\n  open_quantity REAL NOT NULL,\n  avg_entry REAL NOT NULL,\n  avg_exit REAL,\n  gross_pnl REAL NOT NULL,\n  fees REAL NOT NULL,\n  net_pnl REAL NOT NULL,\n  execution_count INTEGER NOT NULL,\n  execution_ids_json TEXT NOT NULL,\n  exits_json TEXT NOT NULL,\n  duration_ms INTEGER,\n  notes TEXT,\n  tags_json TEXT,\n  mistakes_json TEXT,\n  playbook_id TEXT,\n  rating INTEGER,\n  stop_loss REAL,\n  profit_target REAL,\n  reviewed_at TEXT\n, followed_plan INTEGER, emotion TEXT, market_phase TEXT)",
  "CREATE UNIQUE INDEX asset_outlooks_key ON asset_outlooks(asset, horizon, period)",
  "CREATE INDEX attachments_owner ON attachments(owner_type, owner_id)",
  "CREATE INDEX backtest_trades_session ON backtest_trades(session_id, exit_at)",
  "CREATE UNIQUE INDEX executions_account_hash ON executions (account_id, content_hash)",
  "CREATE INDEX executions_account_symbol ON executions (account_id, symbol)",
  "CREATE UNIQUE INDEX import_batch_unique ON import_batches(account_id, format, fingerprint)",
  "CREATE UNIQUE INDEX import_source_alias_unique ON import_source_aliases(account_id, format, alias_key)",
  "CREATE INDEX import_uploads_account ON import_uploads(account_id, created_at)",
  "CREATE INDEX market_csv_symbol_resolution ON market_csv_datasets(symbol, resolution)",
  "CREATE INDEX notes_folder ON notes (folder_id)",
  "CREATE INDEX progress_checks_date ON progress_checks(date)",
  "CREATE INDEX prop_audit_entity ON prop_audit(entity_type, entity_id)",
  "CREATE INDEX prop_entries_account_date ON prop_entries(account_id, occurred_on)",
  "CREATE INDEX prop_entries_date ON prop_entries(occurred_on)",
  "CREATE INDEX prop_receipts_payout ON prop_receipts(payout_id)",
  "CREATE INDEX trade_plans_planned ON trade_plans(planned_at)",
  "CREATE INDEX trade_rule_checks_trade ON trade_rule_checks(trade_key)",
  "CREATE INDEX trades_account_closed ON trades (account_id, closed_at)",
  "CREATE INDEX trades_account_opened ON trades (account_id, opened_at)",
  "CREATE INDEX trades_opened ON trades (opened_at)",
  "CREATE INDEX trades_symbol ON trades (symbol)",
];

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, "..", "src");
const scratchDirs: string[] = [];
const scratch = (prefix = "journal-pkg03-") => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
};
const previousDir = process.env.JOURNAL_DATA_DIR;
const previousPhase = process.env.NEXT_PHASE;
const opened: { $client: Database.Database }[] = [];

type DbModule = typeof import("../src/db");
/** A fresh module graph and no cached connection, as in a newly started process. */
const loadDb = async (dir: string): Promise<DbModule> => {
  process.env.JOURNAL_DATA_DIR = dir;
  delete (globalThis as { __journalDb2?: unknown }).__journalDb2;
  vi.resetModules();
  return import("../src/db");
};
const touch = (mod: DbModule) => {
  opened.push(mod.db as unknown as { $client: Database.Database });
  return mod.db.$client;
};

const legacyDb = (dir: string, statements: string[]) => {
  const raw = new Database(join(dir, "journal.db"));
  for (const sql of statements) raw.exec(sql);
  return raw;
};
const seed = (raw: Database.Database) => {
  raw.exec(`
    INSERT INTO accounts (id, name, kind, created_at) VALUES ('a1', 'Main', 'manual', '2026-01-01T00:00:00Z');
    INSERT INTO executions (id, account_id, symbol, side, quantity, price, executed_at, source, content_hash, created_at)
      VALUES ('e1', 'a1', 'NQ', 'buy', 1, 100, '2026-01-02T10:00:00.000Z', 'manual', 'h1', '2026-01-02T10:00:00Z'),
             ('e2', 'a1', 'NQ', 'sell', 1, 101, '2026-01-02T11:00:00.000Z', 'manual', 'h2', '2026-01-02T11:00:00Z');
    INSERT INTO trades (key, account_id, symbol, direction, status, opened_at, quantity, open_quantity, avg_entry, gross_pnl, fees, net_pnl, execution_count, execution_ids_json, exits_json)
      VALUES ('a1:NQ:1', 'a1', 'NQ', 'long', 'closed', '2026-01-02T10:00:00.000Z', 1, 0, 100, 1, 0, 1, 2, '["e1","e2"]', '[]');
    INSERT INTO notes (id, folder_id, title, content, created_at, updated_at) VALUES ('n1', 'my-notes', 'T', 'C', 'x', 'x');
    INSERT INTO playbooks (id, name, created_at) VALUES ('p1', 'Plan', 'x');
    INSERT INTO settings (key, value) VALUES ('timeZone', '"Europe/Berlin"');
  `);
};
const ROWS = ["accounts", "executions", "trades", "notes", "playbooks", "settings"];
const countRows = (sqlite: Database.Database, table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const shape = (sqlite: Database.Database) => {
  const tables = (
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[]
  )
    .map((t) => t.name)
    .sort();
  return Object.fromEntries(
    tables.map((table) => [
      table,
      (
        sqlite.pragma(`table_info(${table})`) as {
          name: string;
          type: string;
          notnull: number;
          dflt_value: string | null;
          pk: number;
        }[]
      )
        .map(({ name, type, notnull, dflt_value, pk }) => [name, type, notnull, dflt_value, pk])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ]),
  );
};
const indexNames = (sqlite: Database.Database) =>
  (
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[]
  )
    .map((i) => i.name)
    .sort();

afterEach(() => {
  for (const mod of opened.splice(0)) if (mod.$client.open) mod.$client.close();
  delete (globalThis as { __journalDb2?: unknown }).__journalDb2;
  if (previousPhase === undefined) delete process.env.NEXT_PHASE;
  else process.env.NEXT_PHASE = previousPhase;
});
afterAll(() => {
  if (previousDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = previousDir;
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

describe("lazy open and pragmas", () => {
  it("does not touch the data directory at import, and opens nothing during next build", async () => {
    const dir = join(scratch(), "not-yet");
    const mod = await loadDb(dir);
    expect(existsSync(dir)).toBe(false);
    process.env.NEXT_PHASE = "phase-production-build";
    expect(mod.db.select).toBeTypeOf("function");
    mod.db.$client.prepare("SELECT 1").get();
    expect(existsSync(join(dir, "journal.db"))).toBe(false);
    opened.push(mod.db as unknown as { $client: Database.Database });
  });

  it("sets WAL, NORMAL, a 10 s busy timeout, the schema version and the Spotlight marker", async () => {
    const dir = scratch();
    const mod = await loadDb(dir);
    const sqlite = touch(mod);
    expect(sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(sqlite.pragma("synchronous", { simple: true })).toBe(1);
    expect(sqlite.pragma("busy_timeout", { simple: true })).toBe(10000);
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(sqlite.pragma("user_version", { simple: true })).toBe(mod.SCHEMA_VERSION);
    expect(mod.SCHEMA_VERSION).toBe(CURRENT_SCHEMA);
    expect(existsSync(join(dir, ".metadata_never_index"))).toBe(true);
    expect(statSync(join(dir, "journal.db")).mode & 0o777).toBe(0o600);
    // a brand-new journal has nothing worth a pre-migration backup
    expect(existsSync(join(dir, "backups"))).toBe(false);
    for (const name of [
      "trade_plans_trade_key",
      "notes_trade_key",
      "notes_day_date",
      "trades_playbook_id",
      "progress_checks_rule_id",
    ])
      expect(indexNames(sqlite)).toContain(name);
  });
});

describe("migration of existing journals", () => {
  it.each([
    ["an old journal (254eecd)", OLD_SCHEMA],
    ["a journal in the state of main before PKG-03", MAIN_SCHEMA],
  ])("lifts %s without losing rows and matches a fresh schema", async (_label, schema) => {
    const dir = scratch();
    const raw = legacyDb(dir, schema);
    seed(raw);
    raw.close();

    const sqlite = touch(await loadDb(dir));
    for (const table of ROWS) expect(countRows(sqlite, table)).toBe(table === "executions" ? 2 : 1);
    expect(sqlite.pragma("user_version", { simple: true })).toBe(CURRENT_SCHEMA);

    const fresh = touch(await loadDb(scratch()));
    expect(shape(sqlite)).toEqual(shape(fresh));
    expect(indexNames(sqlite)).toEqual(indexNames(fresh));

    // a pre-migration backup of the untouched journal exists and holds the same rows
    const backups = readdirSync(join(dir, "backups")).filter((f) =>
      f.endsWith("-pre-migration.db"),
    );
    expect(backups).toHaveLength(1);
    const snapshot = new Database(join(dir, "backups", backups[0]!), { readonly: true });
    expect(countRows(snapshot, "trades")).toBe(1);
    expect(snapshot.pragma("user_version", { simple: true })).toBe(0);
    snapshot.close();
  });

  it("is idempotent: a second start changes neither schema nor data", async () => {
    const dir = scratch();
    const raw = legacyDb(dir, MAIN_SCHEMA);
    seed(raw);
    raw.close();
    const first = touch(await loadDb(dir));
    const before = shape(first);
    first.close();
    const second = touch(await loadDb(dir));
    expect(shape(second)).toEqual(before);
    expect(countRows(second, "trades")).toBe(1);
    expect(readdirSync(join(dir, "backups"))).toHaveLength(1); // only the first start migrated
  });

  it("refuses a database from a newer app and leaves it untouched", async () => {
    const dir = scratch();
    const raw = legacyDb(dir, MAIN_SCHEMA);
    raw.pragma("user_version = 99");
    raw.close();
    const mod = await loadDb(dir);
    expect(() => mod.db.$client).toThrow(/schema version 99/);
    const check = new Database(join(dir, "journal.db"));
    expect(check.pragma("user_version", { simple: true })).toBe(99);
    check.close();
    expect(existsSync(join(dir, "backups"))).toBe(false);
  });

  it("ensureColumn adds a missing column once and ignores tables that do not exist", async () => {
    const mod = await loadDb(scratch());
    const sqlite = new Database(":memory:");
    sqlite.exec("CREATE TABLE t (id TEXT)");
    mod.ensureColumn(sqlite, "t", "extra", "TEXT NOT NULL DEFAULT ''");
    mod.ensureColumn(sqlite, "t", "extra", "TEXT NOT NULL DEFAULT ''");
    mod.ensureColumn(sqlite, "missing", "x", "TEXT");
    expect((sqlite.pragma("table_info(t)") as { name: string }[]).map((c) => c.name)).toEqual([
      "id",
      "extra",
    ]);
    sqlite.close();
  });
});

describe("schema drift (bootstrap SQL vs Drizzle definitions)", () => {
  it("has no differences in table, column, type, nullability or primary key", async () => {
    const mod = await loadDb(scratch());
    const sqlite = touch(mod);
    const problems: string[] = [];
    for (const value of Object.values(mod)) {
      if (typeof value !== "object" || value === null) continue;
      let config: ReturnType<typeof getTableConfig>;
      try {
        config = getTableConfig(value as Parameters<typeof getTableConfig>[0]);
      } catch {
        continue;
      }
      const actual = new Map(
        (
          sqlite.pragma(`table_info(${config.name})`) as {
            name: string;
            type: string;
            notnull: number;
            pk: number;
          }[]
        ).map((c) => [c.name, c]),
      );
      if (actual.size === 0) problems.push(`table ${config.name} missing in SQL`);
      for (const column of config.columns) {
        const found = actual.get(column.name);
        if (!found) {
          problems.push(`${config.name}.${column.name} missing in SQL`);
          continue;
        }
        const wanted = column.getSQLType().toUpperCase();
        if (found.type.toUpperCase() !== wanted)
          problems.push(`${config.name}.${column.name} type ${found.type} vs ${wanted}`);
        if (Boolean(found.notnull) !== column.notNull && !column.primary)
          problems.push(
            `${config.name}.${column.name} notNull ${found.notnull} vs ${column.notNull}`,
          );
        actual.delete(column.name);
      }
      for (const extra of actual.keys())
        problems.push(`${config.name}.${extra} missing in schema.ts`);
    }
    expect(problems).toEqual([]);
  });
});

/** Runs a TS file with the app's own modules in a separate process, like two Next workers. */
const viteNode = createRequire(
  createRequire(import.meta.url).resolve("vitest/package.json"),
).resolve("vite-node/vite-node.mjs");
const runScript = (script: string, config: string, dir: string) =>
  new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, [viteNode, "-c", config, script], {
      env: { ...process.env, JOURNAL_DATA_DIR: dir, NEXT_TELEMETRY_DISABLED: "1" },
    });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => resolve({ code, out }));
  });

describe("parallel start", () => {
  it("lets two processes initialise a fresh and a legacy journal at once without SQLITE_BUSY", async () => {
    const tools = scratch("journal-pkg03-tools-");
    writeFileSync(
      join(tools, "vite.config.mjs"),
      `export default { resolve: { alias: { "@": ${JSON.stringify(SRC)} } } };`,
    );
    const script = join(tools, "touch.ts");
    writeFileSync(
      script,
      `import { db } from ${JSON.stringify(join(SRC, "db", "index.ts"))};
db.$client.prepare("SELECT count(*) FROM trades").get();
db.$client.prepare("SELECT count(*) FROM trade_plans").get();
console.log("ready", db.$client.pragma("user_version", { simple: true }));`,
    );
    for (let round = 0; round < 6; round++) {
      const dir = scratch();
      if (round % 2 === 1) {
        const raw = legacyDb(dir, OLD_SCHEMA);
        seed(raw);
        raw.close();
      }
      const results = await Promise.all(
        [1, 2, 3].map(() => runScript(script, join(tools, "vite.config.mjs"), dir)),
      );
      for (const result of results) {
        expect(result.out).not.toMatch(/SQLITE_BUSY|database is locked|duplicate column/);
        expect(result.out).toContain(`ready ${CURRENT_SCHEMA}`);
        expect(result.code).toBe(0);
      }
    }
  }, 120_000);
});

describe("backup and restore", () => {
  it("writes a verified, private VACUUM INTO copy with the key and rotates old ones", async () => {
    const dir = scratch();
    writeFileSync(join(dir, ".secret"), "ab".repeat(32), { mode: 0o600 });
    const mod = await loadDb(dir);
    const sqlite = touch(mod);
    seed(sqlite);
    const backup = await import("../src/server/backup");

    const made = backup.createBackup("manual");
    expect(made.integrity).toBe("ok");
    expect(made.foreignKeyViolations).toBe(0);
    expect(made.reason).toBe("manual");
    expect(statSync(join(dir, "backups")).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, "backups", made.name)).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "backups", ".secret")).mode & 0o777).toBe(0o600);

    const restored = new Database(join(dir, "backups", made.name), { readonly: true });
    for (const table of ROWS) expect(countRows(restored, table)).toBe(countRows(sqlite, table));
    expect(restored.pragma("user_version", { simple: true })).toBe(mod.SCHEMA_VERSION);
    restored.close();
    expect(backup.verifyBackup(join(dir, "backups", made.name)).ok).toBe(true);

    for (let i = 0; i < 12; i++) backup.createBackup("manual");
    const list = backup.listBackups();
    expect(list).toHaveLength(10);
    expect(list[0]!.name >= list[9]!.name).toBe(true);
    expect(() => backup.createBackup("../evil")).toThrow(/reason/);
  });

  it("flags a damaged backup instead of calling it good", async () => {
    const dir = scratch();
    const mod = await loadDb(dir);
    touch(mod);
    const backup = await import("../src/server/backup");
    const file = join(dir, "backups", "broken.db");
    mkdirSync(join(dir, "backups"), { recursive: true });
    writeFileSync(file, "not a database at all");
    expect(backup.verifyBackup(file).ok).toBe(false);
  });
});

describe("health", () => {
  it("answers 200 with the schema version and 503 once the database is unreadable", async () => {
    const dir = scratch();
    const mod = await loadDb(dir);
    const sqlite = touch(mod);
    const { GET } = await import("../src/app/api/health/route");
    const request = () =>
      new Request("http://127.0.0.1:3100/api/health", { headers: { host: "127.0.0.1:3100" } });
    const good = await GET(request());
    expect(good.status).toBe(200);
    expect(await good.json()).toEqual({ ok: true, db: true, schemaVersion: CURRENT_SCHEMA });
    sqlite.close();
    const bad = await GET(request());
    expect(bad.status).toBe(503);
    expect(await bad.json()).toMatchObject({ ok: false, db: false });
  });
});

describe("orphans and atomic writes", () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const call = (method: string, body?: unknown) =>
    new Request("http://127.0.0.1:3100/api/x", {
      method,
      headers: { "content-type": "application/json", host: "127.0.0.1:3100" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("deleting a note removes its attachments", async () => {
    const mod = await loadDb(scratch());
    const sqlite = touch(mod);
    seed(sqlite);
    sqlite.exec(`INSERT INTO attachments VALUES ('at1','note','n1','a.png','image/png',1,x'00','x'),
      ('at2','note','other','b.png','image/png',1,x'00','x')`);
    const { DELETE } = await import("../src/app/api/notes/[id]/route");
    expect((await DELETE(call("DELETE"), params("n1"))).status).toBe(200);
    expect(countRows(sqlite, "attachments")).toBe(1);
  });

  it("deleting an account backs up first, then removes trade attachments and rule checks and unlinks plans", async () => {
    const dir = scratch();
    const mod = await loadDb(dir);
    const sqlite = touch(mod);
    seed(sqlite);
    sqlite.exec(`
      INSERT INTO attachments VALUES ('at1','trade','a1:NQ:1','s.png','image/png',1,x'00','x');
      INSERT INTO trade_rule_checks VALUES ('r1','a1:NQ:1','p1','Rule',1);
      INSERT INTO trade_plans (id, symbol, direction, planned_at, trade_key, created_at, updated_at)
        VALUES ('pl1','NQ','long','x','a1:NQ:1','x','x');
    `);
    const { DELETE } = await import("../src/app/api/accounts/[id]/route");
    expect((await DELETE(call("DELETE"), params("a1"))).status).toBe(200);
    expect(countRows(sqlite, "accounts")).toBe(0);
    expect(countRows(sqlite, "attachments")).toBe(0);
    expect(countRows(sqlite, "trade_rule_checks")).toBe(0);
    expect(sqlite.prepare("SELECT trade_key FROM trade_plans").get()).toEqual({ trade_key: null });
    const snapshot = readdirSync(join(dir, "backups")).find((f) => f.endsWith("-pre-delete.db"));
    expect(snapshot).toBeDefined();
    const old = new Database(join(dir, "backups", snapshot!), { readonly: true });
    expect(countRows(old, "accounts")).toBe(1);
    old.close();
  });

  it("clearing an account also backs up and cleans trade dependents", async () => {
    const dir = scratch();
    const mod = await loadDb(dir);
    const sqlite = touch(mod);
    seed(sqlite);
    sqlite.exec(`INSERT INTO trade_rule_checks VALUES ('r1','a1:NQ:1','p1','Rule',1)`);
    const { POST } = await import("../src/app/api/accounts/[id]/actions/route");
    expect((await POST(call("POST", { action: "clear" }), params("a1"))).status).toBe(200);
    expect(countRows(sqlite, "trades")).toBe(0);
    expect(countRows(sqlite, "trade_rule_checks")).toBe(0);
    expect(readdirSync(join(dir, "backups")).some((f) => f.endsWith("-pre-clear.db"))).toBe(true);
  });

  it("bulk tagging is all-or-nothing", async () => {
    const mod = await loadDb(scratch());
    const sqlite = touch(mod);
    seed(sqlite);
    sqlite.exec(`INSERT INTO trades (key, account_id, symbol, direction, status, opened_at, quantity, open_quantity, avg_entry, gross_pnl, fees, net_pnl, execution_count, execution_ids_json, exits_json, tags_json)
      VALUES ('a1:NQ:2', 'a1', 'NQ', 'long', 'closed', '2026-01-03T10:00:00.000Z', 1, 0, 100, 1, 0, 1, 0, '[]', '[]', '{broken')`);
    const { POST } = await import("../src/app/api/trades/bulk/route");
    const response = await POST(
      call("POST", { keys: ["a1:NQ:1", "a1:NQ:2"], action: "tag", tag: "x" }),
    );
    // the damaged tag list no longer breaks the call, and both rows are tagged together
    expect(response.status).toBe(200);
    const tags = sqlite.prepare("SELECT key, tags_json FROM trades ORDER BY key").all();
    expect(tags).toEqual([
      { key: "a1:NQ:1", tags_json: '["x"]' },
      { key: "a1:NQ:2", tags_json: '["x"]' },
    ]);
  });

  it("deleting executions and rebuilding the account happen in one transaction", async () => {
    const mod = await loadDb(scratch());
    const sqlite = touch(mod);
    seed(sqlite);
    const rebuild = await import("../src/server/rebuild");
    const spy = vi.spyOn(rebuild, "rebuildAccount").mockImplementation(() => {
      throw new Error("rebuild failed");
    });
    const { deleteExecutionsForTrades } = await import("../src/server/executions");
    expect(() => deleteExecutionsForTrades("a1", ["e1"])).toThrow("rebuild failed");
    spy.mockRestore();
    expect(countRows(sqlite, "executions")).toBe(2);
  });
});

describe("export", () => {
  it("carries the schema version and the tables that were missing", async () => {
    const mod = await loadDb(scratch());
    touch(mod);
    const { GET } = await import("../src/app/api/export/route");
    const response = await GET(
      new Request("http://127.0.0.1:3100/api/export", { headers: { host: "127.0.0.1:3100" } }),
    );
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.schemaVersion).toBe(CURRENT_SCHEMA);
    for (const key of ["sessionRoutines", "newsWeeks", "tradeExcursions"])
      expect(Array.isArray(body[key])).toBe(true);
  });
});

describe("safeJsonParse", () => {
  it("returns the fallback for missing or damaged JSON instead of throwing", async () => {
    const { safeJsonParse } = await import("../src/lib/safe-json");
    expect(safeJsonParse('["a"]', [] as string[])).toEqual(["a"]);
    expect(safeJsonParse("{broken", ["fallback"])).toEqual(["fallback"]);
    expect(safeJsonParse(null, 7)).toBe(7);
    expect(safeJsonParse(undefined, null)).toBeNull();
    expect(safeJsonParse("", [])).toEqual([]);
  });
});
