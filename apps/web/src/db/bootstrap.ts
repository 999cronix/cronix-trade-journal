/**
 * Idempotent schema bootstrap, run once per schema version by `db/index.ts` inside a locked
 * transaction. Self-hosted software should never make its user run a migration tool; a column
 * added after a table first shipped goes into the CREATE statement below (fresh journals) and
 * into `COLUMN_MIGRATIONS` in `db/index.ts` (existing journals).
 *
 * Keep in sync with schema.ts.
 */
/** Backtest sessions and their trades are kept apart from the journal's trades/executions. */
// One row per CSV upload; its executions carry upload_id (the "load tag").
export const UPLOAD_SQL = `
CREATE TABLE IF NOT EXISTS import_uploads (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, file_name TEXT NOT NULL, format TEXT NOT NULL, inserted INTEGER NOT NULL, duplicates INTEGER NOT NULL, before_watermark INTEGER NOT NULL, manual_matches INTEGER NOT NULL, watermark TEXT, from_time TEXT, to_time TEXT, replaced_json TEXT NOT NULL DEFAULT '{"executions":[],"trades":[]}', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS import_uploads_account ON import_uploads(account_id, created_at);
`;

// Trade plans are written before a trade and may be linked to the real trade afterwards.
export const NEWS_SQL = `
CREATE TABLE IF NOT EXISTS session_routines (date TEXT PRIMARY KEY, bias TEXT NOT NULL DEFAULT '', levels TEXT NOT NULL DEFAULT '', max_trades INTEGER, phase TEXT NOT NULL DEFAULT '', followed INTEGER, emotion TEXT NOT NULL DEFAULT '', tomorrow TEXT NOT NULL DEFAULT '', state_before TEXT NOT NULL DEFAULT '', state_reason TEXT NOT NULL DEFAULT '', clarity TEXT NOT NULL DEFAULT '', scenarios TEXT NOT NULL DEFAULT '', max_risk REAL, plan_break TEXT NOT NULL DEFAULT '', notrade_waited INTEGER, notrade_note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS news_weeks (week_start TEXT PRIMARY KEY, types_json TEXT NOT NULL, events_json TEXT NOT NULL, fetched_at TEXT NOT NULL);
`;

export const PLAN_SQL = `
CREATE TABLE IF NOT EXISTS trade_plans (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', account_id TEXT, playbook_id TEXT, planned_at TEXT NOT NULL, timeframe TEXT NOT NULL DEFAULT '', entry REAL, stop REAL, target REAL, size REAL, risk_amount REAL, thesis TEXT NOT NULL DEFAULT '', confluences_json TEXT NOT NULL DEFAULT '[]', scenarios_json TEXT NOT NULL DEFAULT '[]', invalidation TEXT NOT NULL DEFAULT '', management TEXT NOT NULL DEFAULT '', emotion TEXT NOT NULL DEFAULT '', checked_json TEXT NOT NULL DEFAULT '[]', market_phase TEXT NOT NULL DEFAULT '', trade_key TEXT, followed_plan INTEGER, review TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', horizon TEXT NOT NULL DEFAULT 'daily', setup_type TEXT NOT NULL DEFAULT '', indicators TEXT NOT NULL DEFAULT '', targets_json TEXT NOT NULL DEFAULT '[]', steps_json TEXT NOT NULL DEFAULT '[]', mind_json TEXT NOT NULL DEFAULT '{}', mind_skip TEXT NOT NULL DEFAULT '', outcome_reason TEXT NOT NULL DEFAULT '', ready_at TEXT, risk_override TEXT NOT NULL DEFAULT '', add_checks_json TEXT NOT NULL DEFAULT '[]', context TEXT NOT NULL DEFAULT '', "trigger" TEXT NOT NULL DEFAULT '', what_happened TEXT NOT NULL DEFAULT '', range_high REAL, range_low REAL, range_tf TEXT NOT NULL DEFAULT '', levels_json TEXT NOT NULL DEFAULT '[]', reactions_json TEXT NOT NULL DEFAULT '{}', order_type TEXT NOT NULL DEFAULT '', activation TEXT NOT NULL DEFAULT '', alerts_set INTEGER NOT NULL DEFAULT 0, cvd_read TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS trade_plans_planned ON trade_plans(planned_at);
CREATE TABLE IF NOT EXISTS reflection_entries (id TEXT PRIMARY KEY, scope TEXT NOT NULL, period_key TEXT NOT NULL, question_key TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', choice TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(scope, period_key, question_key));
`;

// Daily/weekly outlook per asset (context note; chart images are attachments) and news events.
export const OUTLOOK_SQL = `
CREATE TABLE IF NOT EXISTS asset_outlooks (id TEXT PRIMARY KEY, asset TEXT NOT NULL, horizon TEXT NOT NULL, period TEXT NOT NULL, context TEXT NOT NULL DEFAULT '', market_phase TEXT NOT NULL DEFAULT '', big_high REAL, big_low REAL, inner_high REAL, inner_low REAL, read_json TEXT NOT NULL DEFAULT '[]', valid_until TEXT NOT NULL DEFAULT '', invalidation_json TEXT NOT NULL DEFAULT '[]', entry_zone TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', key_level REAL, wyckoff_phase TEXT NOT NULL DEFAULT '', back_inside_range INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS asset_outlooks_key ON asset_outlooks(asset, horizon, period);
CREATE TABLE IF NOT EXISTS market_events (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, expectation TEXT NOT NULL DEFAULT '', reaction TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS week_plans (week_start TEXT PRIMARY KEY, week_type TEXT NOT NULL DEFAULT 'normal', risk_pct REAL, max_trades INTEGER, note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_rule_status (rule_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'draft', decided_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS market_rule_obs (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, date TEXT NOT NULL, symbol TEXT NOT NULL DEFAULT '', worked INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_rule_obs_rule ON market_rule_obs(rule_id, date);
`;

export const BACKTEST_SQL = `
CREATE TABLE IF NOT EXISTS backtest_sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL, contract TEXT NOT NULL, start_balance REAL NOT NULL, leverage REAL NOT NULL DEFAULT 20, risk_pct REAL NOT NULL DEFAULT 1, start_at INTEGER NOT NULL, cursor_at INTEGER, timeframe TEXT NOT NULL DEFAULT '5m', notes TEXT NOT NULL DEFAULT '', challenge_json TEXT, scenario TEXT NOT NULL DEFAULT '', fill_model TEXT NOT NULL DEFAULT 'classic', fee_bps REAL NOT NULL DEFAULT 4.5, maker_fee_bps REAL NOT NULL DEFAULT 1.5, slippage_ticks REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backtest_trades (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES backtest_sessions(id) ON DELETE CASCADE, contract TEXT NOT NULL, direction TEXT NOT NULL, order_type TEXT NOT NULL, contracts INTEGER NOT NULL, entry REAL NOT NULL, stop REAL NOT NULL, target REAL, exit REAL NOT NULL, entry_at INTEGER NOT NULL, exit_at INTEGER NOT NULL, exit_reason TEXT NOT NULL, pnl REAL NOT NULL, gross_pnl REAL, commission REAL NOT NULL, r REAL NOT NULL, mfe_r REAL NOT NULL, mae_r REAL NOT NULL, timeframe TEXT NOT NULL, playbook_id TEXT, bias TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', mistakes TEXT NOT NULL DEFAULT '', learnings TEXT NOT NULL DEFAULT '', thoughts TEXT NOT NULL DEFAULT '', emotion TEXT, followed_plan INTEGER, exits_json TEXT, is_reference INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS backtest_trades_session ON backtest_trades(session_id, exit_at);
`;

export const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  broker TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  initial_balance REAL NOT NULL DEFAULT 0,
  profit_calc_method TEXT NOT NULL DEFAULT 'fifo',
  credentials_enc TEXT,
  auto_sync INTEGER NOT NULL DEFAULT 0,
  last_sync_at TEXT,
  snapshot_json TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  quantity REAL NOT NULL,
  price REAL NOT NULL,
  fee REAL NOT NULL DEFAULT 0,
  executed_at TEXT NOT NULL,
  asset_class TEXT,
  source TEXT NOT NULL,
  import_metadata_json TEXT,
  upload_id TEXT,
  content_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS executions_account_hash ON executions (account_id, content_hash);
CREATE INDEX IF NOT EXISTS executions_account_symbol ON executions (account_id, symbol);

CREATE TABLE IF NOT EXISTS trades (
  key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  asset_class TEXT,
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  quantity REAL NOT NULL,
  open_quantity REAL NOT NULL,
  avg_entry REAL NOT NULL,
  avg_exit REAL,
  gross_pnl REAL NOT NULL,
  fees REAL NOT NULL,
  net_pnl REAL NOT NULL,
  execution_count INTEGER NOT NULL,
  execution_ids_json TEXT NOT NULL,
  exits_json TEXT NOT NULL,
  duration_ms INTEGER,
  notes TEXT,
  tags_json TEXT,
  mistakes_json TEXT,
  playbook_id TEXT,
  rating INTEGER,
  stop_loss REAL,
  profit_target REAL,
  reviewed_at TEXT,
  followed_plan INTEGER,
  emotion TEXT,
  market_phase TEXT,
  entry_type TEXT,
  process_outcome_quadrant TEXT,
  error_category TEXT,
  plan_adherence_score INTEGER,
  inline_reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS trades_account_closed ON trades (account_id, closed_at);
CREATE INDEX IF NOT EXISTS trades_symbol ON trades (symbol);
CREATE INDEX IF NOT EXISTS trades_opened ON trades (opened_at);
CREATE INDEX IF NOT EXISTS trades_account_opened ON trades (account_id, opened_at);

CREATE TABLE IF NOT EXISTS market_csv_datasets (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL,
 resolution TEXT NOT NULL, currency TEXT NOT NULL, price_basis TEXT NOT NULL,
 bars_json TEXT NOT NULL, imported_at TEXT NOT NULL,
 bar_count INTEGER NOT NULL, first_time INTEGER NOT NULL, last_time INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS market_csv_symbol_resolution ON market_csv_datasets(symbol, resolution);

CREATE TABLE IF NOT EXISTS trade_excursions (
  trade_key TEXT PRIMARY KEY REFERENCES trades(key) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  provider TEXT NOT NULL,
  symbol TEXT NOT NULL,
  resolution TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  estimate_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_days (
  date TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  tags_json TEXT,
  trade_key TEXT,
  day_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_folder ON notes (folder_id);

CREATE TABLE IF NOT EXISTS playbooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rules_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'both',
  market_regime TEXT NOT NULL DEFAULT '',
  prerequisites_json TEXT NOT NULL DEFAULT '[]',
  triggers_json TEXT NOT NULL DEFAULT '[]',
  entry_rule TEXT NOT NULL DEFAULT '',
  stop_rule TEXT NOT NULL DEFAULT '',
  targets_rule TEXT NOT NULL DEFAULT '',
  management_rule TEXT NOT NULL DEFAULT '',
  invalidation TEXT NOT NULL DEFAULT '',
  mistakes_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT '',
  rep_goal INTEGER NOT NULL DEFAULT 100,
  rules_changed_at TEXT,
  is_focus_setup INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS attachments_owner ON attachments(owner_type, owner_id);
CREATE TABLE IF NOT EXISTS note_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trade_rule_checks (id TEXT PRIMARY KEY, trade_key TEXT NOT NULL, playbook_id TEXT NOT NULL, rule TEXT NOT NULL, followed INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS trade_rule_checks_trade ON trade_rule_checks(trade_key);
CREATE TABLE IF NOT EXISTS progress_rules (id TEXT PRIMARY KEY, title TEXT NOT NULL, stage TEXT NOT NULL, weekdays_json TEXT NOT NULL, created_at TEXT NOT NULL, archived_at TEXT);
CREATE TABLE IF NOT EXISTS progress_checks (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, date TEXT NOT NULL, done INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS progress_checks_date ON progress_checks(date);
CREATE TABLE IF NOT EXISTS missed_trades (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL, observed_at TEXT NOT NULL, playbook_id TEXT, entry REAL, stop REAL, target REAL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, archived_at TEXT);
CREATE TABLE IF NOT EXISTS learn_progress (id TEXT PRIMARY KEY, kind TEXT NOT NULL, item_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', anchor_date TEXT, stage INTEGER NOT NULL DEFAULT 0, due_date TEXT, last_review_date TEXT, last_answer TEXT, good_streak INTEGER NOT NULL DEFAULT 0, done_at TEXT, replay_hits INTEGER, replay_total INTEGER, exercise_json TEXT NOT NULL DEFAULT '{}', teach_back TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS learn_progress_item ON learn_progress(kind, item_id);
CREATE INDEX IF NOT EXISTS learn_progress_due ON learn_progress(kind, due_date);
CREATE TABLE IF NOT EXISTS positions_snapshots (id TEXT PRIMARY KEY, source TEXT NOT NULL, file_name TEXT NOT NULL DEFAULT '', account_id TEXT, as_of TEXT NOT NULL, total_market_value REAL, total_unrealized_pnl REAL, raw_meta_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS position_rows (id TEXT PRIMARY KEY, snapshot_id TEXT NOT NULL REFERENCES positions_snapshots(id) ON DELETE CASCADE, symbol TEXT NOT NULL, asset_class TEXT NOT NULL DEFAULT '', side TEXT NOT NULL, quantity REAL NOT NULL, avg_cost REAL, mark_price REAL, market_value REAL, unrealized_pnl REAL, currency TEXT NOT NULL DEFAULT '', weight_pct REAL);
CREATE INDEX IF NOT EXISTS position_rows_snapshot ON position_rows(snapshot_id);
CREATE INDEX IF NOT EXISTS positions_snapshots_as_of ON positions_snapshots(as_of);
${BACKTEST_SQL}
${PLAN_SQL}
${UPLOAD_SQL}

INSERT OR IGNORE INTO folders (id, name, kind, created_at) VALUES
  ('all', 'All notes', 'system', '2026-01-01T00:00:00Z'),
  ('trade-notes', 'Trade notes', 'system', '2026-01-01T00:00:00Z'),
  ('daily-journal', 'Daily journal', 'system', '2026-01-01T00:00:00Z'),
  ('session-recaps', 'Session recaps', 'system', '2026-01-01T00:00:00Z'),
  ('my-notes', 'My notes', 'system', '2026-01-01T00:00:00Z');

CREATE TABLE IF NOT EXISTS prop_accounts (
 id TEXT PRIMARY KEY, firm TEXT NOT NULL, name TEXT NOT NULL, program TEXT NOT NULL,
 status TEXT NOT NULL, currency TEXT NOT NULL, size_minor INTEGER, parent_id TEXT REFERENCES prop_accounts(id),
 journal_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
 opened_on TEXT NOT NULL, closed_on TEXT, renewal_on TEXT, renewal_minor INTEGER, notes TEXT NOT NULL DEFAULT '',
 archived INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prop_entries (
 id TEXT PRIMARY KEY, account_id TEXT REFERENCES prop_accounts(id), firm TEXT NOT NULL, kind TEXT NOT NULL,
 category TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, split_bps INTEGER NOT NULL,
 fee_minor INTEGER NOT NULL, occurred_on TEXT NOT NULL, due_on TEXT, status TEXT NOT NULL,
 parent_id TEXT REFERENCES prop_entries(id), reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 voided INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prop_entries_account_date ON prop_entries(account_id, occurred_on);
CREATE INDEX IF NOT EXISTS prop_entries_date ON prop_entries(occurred_on);
CREATE TABLE IF NOT EXISTS prop_receipts (
 id TEXT PRIMARY KEY, payout_id TEXT NOT NULL REFERENCES prop_entries(id), kind TEXT NOT NULL, amount_minor INTEGER NOT NULL,
 occurred_on TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prop_receipts_payout ON prop_receipts(payout_id);
CREATE TABLE IF NOT EXISTS prop_audit (
 id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT,
 after_json TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prop_audit_entity ON prop_audit(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS import_sources (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 format TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS import_source_aliases (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 format TEXT NOT NULL, alias_key TEXT NOT NULL,
 source_id TEXT NOT NULL REFERENCES import_sources(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS import_source_alias_unique ON import_source_aliases(account_id, format, alias_key);
CREATE TABLE IF NOT EXISTS import_batches (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 format TEXT NOT NULL, fingerprint TEXT NOT NULL, raw_hash TEXT NOT NULL, time_zone TEXT NOT NULL,
 source_ids_json TEXT NOT NULL, from_time TEXT NOT NULL, to_time TEXT NOT NULL,
 snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS import_batch_unique ON import_batches(account_id, format, fingerprint);
`;

/**
 * Indexes that were missing from older journals. Run after the column migrations so every
 * indexed column exists, even in a journal that predates it.
 */
export const INDEX_SQL = `
CREATE INDEX IF NOT EXISTS trade_plans_trade_key ON trade_plans(trade_key);
CREATE INDEX IF NOT EXISTS notes_trade_key ON notes(trade_key);
CREATE INDEX IF NOT EXISTS notes_day_date ON notes(day_date);
CREATE INDEX IF NOT EXISTS trades_playbook_id ON trades(playbook_id);
CREATE INDEX IF NOT EXISTS progress_checks_rule_id ON progress_checks(rule_id);
`;
