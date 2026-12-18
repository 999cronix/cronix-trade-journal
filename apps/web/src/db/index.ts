import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backupDatabase } from "@/server/backup";
import * as schema from "./schema";
import { BOOTSTRAP_SQL, INDEX_SQL, NEWS_SQL, OUTLOOK_SQL, PLAN_SQL, UPLOAD_SQL } from "./bootstrap";

export const dataDir = (): string => process.env.JOURNAL_DATA_DIR ?? join(process.cwd(), "data");

/**
 * Schema version kept in `PRAGMA user_version`.
 *   0  journal from before versioning (any older state, including the lazy ALTER era)
 *   1  reserved: the unversioned state
 *   2  one locked migration that creates every table, column and index below
 *   3  learn_progress (PKG-17a)
 *   4  backtest_sessions.scenario (PKG-18)
 *   5  trade_plans.risk_override (PKG-09)
 *   6  week_plans, market_rule_status, market_rule_obs, asset_outlooks columns (PKG-10)
 *   7  session_routines and trades review columns (PKG-14)
 *   8  playbooks card columns (PKG-16)
 *   9  positions_snapshots, position_rows (PKG-08)
 *  10  trade_plans.add_checks_json (PKG-13)
 *  11  reflection_entries (PKG-15)
 *  12  trade_plans plan grammar columns (PKG-11)
 *  13  backtest_sessions fill model / fees / slippage, backtest_trades.gross_pnl (PKG-19)
 *  14  backtest_trades.is_reference (PKG-19b playbook bridge)
 * A later change adds its column to `COLUMN_MIGRATIONS` (and to the CREATE in bootstrap.ts and to
 * schema.ts), and raises this number.
 */
export const SCHEMA_VERSION = 14;

/** Adds a column to an existing table; a table that does not exist yet gets it from its CREATE. */
export function ensureColumn(
  sqlite: Database.Database,
  table: string,
  column: string,
  definition: string,
): void {
  const columns = sqlite.pragma(`table_info(${table})`) as { name: string }[];
  if (columns.length && !columns.some((c) => c.name === column))
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN "${column}" ${definition}`);
}

/** Columns that older journals lack. Fresh journals get them from the CREATE statements. */
export const COLUMN_MIGRATIONS = [
  ["executions", "import_metadata_json", "TEXT"],
  ["executions", "upload_id", "TEXT"],
  ["trades", "followed_plan", "INTEGER"],
  ["trades", "emotion", "TEXT"],
  ["trades", "market_phase", "TEXT"],
  ["trades", "entry_type", "TEXT"],
  ["trades", "process_outcome_quadrant", "TEXT"],
  ["trades", "error_category", "TEXT"],
  ["trades", "plan_adherence_score", "INTEGER"],
  ["trades", "inline_reviewed_at", "TEXT"],
  ["session_routines", "state_before", "TEXT NOT NULL DEFAULT ''"],
  ["session_routines", "state_reason", "TEXT NOT NULL DEFAULT ''"],
  ["session_routines", "clarity", "TEXT NOT NULL DEFAULT ''"],
  ["session_routines", "scenarios", "TEXT NOT NULL DEFAULT ''"],
  ["session_routines", "max_risk", "REAL"],
  ["session_routines", "plan_break", "TEXT NOT NULL DEFAULT ''"],
  ["session_routines", "notrade_waited", "INTEGER"],
  ["session_routines", "notrade_note", "TEXT NOT NULL DEFAULT ''"],
  ["market_csv_datasets", "bar_count", "INTEGER NOT NULL DEFAULT 0"],
  ["market_csv_datasets", "first_time", "INTEGER NOT NULL DEFAULT 0"],
  ["market_csv_datasets", "last_time", "INTEGER NOT NULL DEFAULT 0"],
  ["trade_plans", "market_phase", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "title", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "horizon", "TEXT NOT NULL DEFAULT 'daily'"],
  ["trade_plans", "setup_type", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "indicators", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "targets_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["trade_plans", "steps_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["trade_plans", "mind_json", "TEXT NOT NULL DEFAULT '{}'"],
  ["trade_plans", "mind_skip", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "outcome_reason", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "ready_at", "TEXT"],
  ["trade_plans", "risk_override", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "add_checks_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["trade_plans", "context", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "trigger", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "what_happened", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "range_high", "REAL"],
  ["trade_plans", "range_low", "REAL"],
  ["trade_plans", "range_tf", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "levels_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["trade_plans", "reactions_json", "TEXT NOT NULL DEFAULT '{}'"],
  ["trade_plans", "order_type", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "activation", "TEXT NOT NULL DEFAULT ''"],
  ["trade_plans", "alerts_set", "INTEGER NOT NULL DEFAULT 0"],
  ["trade_plans", "cvd_read", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "market_phase", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "big_high", "REAL"],
  ["asset_outlooks", "big_low", "REAL"],
  ["asset_outlooks", "inner_high", "REAL"],
  ["asset_outlooks", "inner_low", "REAL"],
  ["asset_outlooks", "read_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["asset_outlooks", "valid_until", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "invalidation_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["asset_outlooks", "entry_zone", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "state", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "key_level", "REAL"],
  ["asset_outlooks", "wyckoff_phase", "TEXT NOT NULL DEFAULT ''"],
  ["asset_outlooks", "back_inside_range", "INTEGER NOT NULL DEFAULT 0"],
  ["backtest_sessions", "challenge_json", "TEXT"],
  ["backtest_sessions", "scenario", "TEXT NOT NULL DEFAULT ''"],
  ["backtest_sessions", "fill_model", "TEXT NOT NULL DEFAULT 'classic'"],
  ["backtest_sessions", "fee_bps", "REAL NOT NULL DEFAULT 4.5"],
  ["backtest_sessions", "maker_fee_bps", "REAL NOT NULL DEFAULT 1.5"],
  ["backtest_sessions", "slippage_ticks", "REAL NOT NULL DEFAULT 0"],
  ["backtest_trades", "gross_pnl", "REAL"],
  ["backtest_trades", "thoughts", "TEXT NOT NULL DEFAULT ''"],
  ["backtest_trades", "emotion", "TEXT"],
  ["backtest_trades", "followed_plan", "INTEGER"],
  ["backtest_trades", "exits_json", "TEXT"],
  ["backtest_trades", "is_reference", "INTEGER NOT NULL DEFAULT 0"],
  ["playbooks", "direction", "TEXT NOT NULL DEFAULT 'both'"],
  ["playbooks", "market_regime", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "prerequisites_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["playbooks", "triggers_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["playbooks", "entry_rule", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "stop_rule", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "targets_rule", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "management_rule", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "invalidation", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "mistakes_json", "TEXT NOT NULL DEFAULT '[]'"],
  ["playbooks", "source", "TEXT NOT NULL DEFAULT ''"],
  ["playbooks", "rep_goal", "INTEGER NOT NULL DEFAULT 100"],
  ["playbooks", "rules_changed_at", "TEXT"],
  ["playbooks", "is_focus_setup", "INTEGER NOT NULL DEFAULT 0"],
] as const;

const version = (sqlite: Database.Database) =>
  sqlite.pragma("user_version", { simple: true }) as number;

/**
 * Brings a journal to SCHEMA_VERSION. Everything runs in one `BEGIN IMMEDIATE` transaction, so a
 * second process waits (busy_timeout) and then finds the work done; a failure rolls back whole.
 * An existing journal is copied to backups/ first.
 */
export function migrateDatabase(sqlite: Database.Database, directory: string): void {
  if (version(sqlite) > SCHEMA_VERSION)
    throw new Error(
      `journal.db has schema version ${version(sqlite)}, but this app only understands up to ${SCHEMA_VERSION}. Update the app; the database was left untouched.`,
    );
  // A copy of an existing journal first. Another process may be migrating it right now and a
  // schema change under VACUUM INTO makes it fail, so look again each time and retry.
  for (let attempt = 0; ; attempt++) {
    if (version(sqlite) >= SCHEMA_VERSION) return;
    const hasData = sqlite
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'")
      .get();
    if (!hasData) break;
    try {
      backupDatabase(sqlite, directory, "pre-migration");
      break;
    } catch (error) {
      if (attempt >= 3) throw error;
      sleep(100);
    }
  }
  sqlite
    .transaction(() => {
      if (version(sqlite) >= SCHEMA_VERSION) return; // another process finished first
      sqlite.exec(BOOTSTRAP_SQL + PLAN_SQL + UPLOAD_SQL + NEWS_SQL + OUTLOOK_SQL);
      for (const [table, column, definition] of COLUMN_MIGRATIONS)
        ensureColumn(sqlite, table, column, definition);
      // Materialize CSV bounds once so connection and range lookups never scan candle JSON.
      sqlite.exec(`UPDATE market_csv_datasets SET
        bar_count = json_array_length(bars_json),
        first_time = json_extract(bars_json, '$[0].time'),
        last_time = json_extract(bars_json, '$[#-1].time') WHERE bar_count = 0`);
      sqlite.exec(INDEX_SQL);
      sqlite.pragma(`user_version = ${SCHEMA_VERSION}`);
    })
    .immediate();
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Switching the journal mode needs an exclusive moment and ignores the busy handler: retry. */
const enableWal = (sqlite: Database.Database) => {
  for (let attempt = 0; ; attempt++) {
    if (String(sqlite.pragma("journal_mode", { simple: true })).toLowerCase() === "wal") return;
    try {
      sqlite.pragma("journal_mode = WAL");
      return;
    } catch (error) {
      if (attempt >= 40 || !/SQLITE_BUSY|locked/i.test(String(error))) throw error;
      sleep(50);
    }
  }
};

const createDb = () => {
  // `next build` imports every route in a worker; it must never lock or create the real file.
  if (process.env.NEXT_PHASE === "phase-production-build") {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    migrateDatabase(sqlite, "");
    return drizzle(sqlite, { schema });
  }
  const dir = dataDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const marker = join(dir, ".metadata_never_index"); // keeps Spotlight out of the journal
  if (!existsSync(marker)) writeFileSync(marker, "");
  const sqlite = new Database(join(dir, "journal.db"), { timeout: 10_000 });
  try {
    sqlite.pragma("busy_timeout = 10000");
    enableWal(sqlite);
    // WAL + NORMAL cannot corrupt the file; a power cut may lose the last commit. The checkpoint
    // fsync is cheap and makes macOS flush to the platter when the WAL is folded in.
    sqlite.pragma("synchronous = NORMAL");
    sqlite.pragma("checkpoint_fullfsync = ON");
    sqlite.pragma("foreign_keys = ON");
    migrateDatabase(sqlite, dir);
  } catch (error) {
    sqlite.close();
    throw error;
  }
  // Private journal: owner-only, including the WAL side files.
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = join(dir, `journal.db${suffix}`);
    if (existsSync(file)) chmodSync(file, 0o600);
  }
  return drizzle(sqlite, { schema });
};

type Db = ReturnType<typeof createDb>;

/**
 * One connection per process, opened on first use (not at import) and shared across Next dev hot
 * reloads. Keyed by schema version so a dev server that still holds a connection from before a
 * schema change opens a migrated one instead of needing a restart.
 */
const globalForDb = globalThis as unknown as {
  __journalDb2?: { version: number; db: Db };
  __journalExitHook?: boolean;
};
const open = (): Db => {
  const cached = globalForDb.__journalDb2;
  if (cached && cached.version === SCHEMA_VERSION) return cached.db;
  const created = createDb();
  globalForDb.__journalDb2 = { version: SCHEMA_VERSION, db: created };
  if (!globalForDb.__journalExitHook) {
    globalForDb.__journalExitHook = true;
    process.on("exit", () => {
      const client = globalForDb.__journalDb2?.db.$client;
      if (client?.open) client.close(); // folds the WAL back into journal.db
    });
  }
  return created;
};

export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const real = open();
    const value = Reflect.get(real, property, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export * from "./schema";
