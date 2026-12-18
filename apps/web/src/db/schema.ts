import {
  blob,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

export const importSources = sqliteTable("import_sources", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  format: text("format").notNull(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
});
export const importSourceAliases = sqliteTable(
  "import_source_aliases",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    format: text("format").notNull(),
    aliasKey: text("alias_key").notNull(),
    sourceId: text("source_id")
      .notNull()
      .references(() => importSources.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("import_source_alias_unique").on(table.accountId, table.format, table.aliasKey),
  ],
);
export const importBatches = sqliteTable(
  "import_batches",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    format: text("format").notNull(),
    fingerprint: text("fingerprint").notNull(),
    rawHash: text("raw_hash").notNull(),
    timeZone: text("time_zone").notNull(),
    sourceIdsJson: text("source_ids_json").notNull(),
    fromTime: text("from_time").notNull(),
    toTime: text("to_time").notNull(),
    snapshotJson: text("snapshot_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("import_batch_unique").on(table.accountId, table.format, table.fingerprint),
  ],
);

/** One journal account = one broker/platform's trades (TradeZella's model, kept). */
export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** SDK broker id for sync accounts; free text label otherwise. */
  broker: text("broker").notNull().default(""),
  kind: text("kind", { enum: ["sync", "import", "manual"] }).notNull(),
  currency: text("currency").notNull().default("USD"),
  initialBalance: real("initial_balance").notNull().default(0),
  profitCalcMethod: text("profit_calc_method", { enum: ["fifo", "lifo", "wavg"] })
    .notNull()
    .default("fifo"),
  /** AES-256-GCM envelope, present only for kind = "sync". */
  credentialsEnc: text("credentials_enc"),
  autoSync: integer("auto_sync", { mode: "boolean" }).notNull().default(false),
  lastSyncAt: text("last_sync_at"),
  /** Latest snapshot from sync, for display: { equity, positions } JSON. */
  snapshotJson: text("snapshot_json"),
  archivedAt: text("archived_at"),
  createdAt: text("created_at").notNull(),
});

export const executions = sqliteTable(
  "executions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    symbol: text("symbol").notNull(),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    quantity: real("quantity").notNull(),
    price: real("price").notNull(),
    fee: real("fee").notNull().default(0),
    executedAt: text("executed_at").notNull(),
    assetClass: text("asset_class"),
    source: text("source", { enum: ["sync", "import", "manual"] }).notNull(),
    importMetadataJson: text("import_metadata_json"),
    /** Dedup key: identical fills are inserted once per account. */
    contentHash: text("content_hash").notNull(),
    createdAt: text("created_at").notNull(),
    /** The CSV upload that brought this fill in; null for manual, sync and older imports. */
    uploadId: text("upload_id"),
  },
  (table) => [
    uniqueIndex("executions_account_hash").on(table.accountId, table.contentHash),
    index("executions_account_symbol").on(table.accountId, table.symbol),
  ],
);

/**
 * Materialized round trips. Computed columns are overwritten on every rebuild;
 * annotation columns (notes → reviewedAt) belong to the user and survive
 * rebuilds because the row key is rebuild-stable.
 */
export const trades = sqliteTable(
  "trades",
  {
    key: text("key").primaryKey(),
    accountId: text("account_id").notNull(),
    symbol: text("symbol").notNull(),
    assetClass: text("asset_class"),
    direction: text("direction", { enum: ["long", "short"] }).notNull(),
    status: text("status", { enum: ["open", "win", "loss", "breakeven"] }).notNull(),
    openedAt: text("opened_at").notNull(),
    closedAt: text("closed_at"),
    quantity: real("quantity").notNull(),
    openQuantity: real("open_quantity").notNull(),
    avgEntry: real("avg_entry").notNull(),
    avgExit: real("avg_exit"),
    grossPnl: real("gross_pnl").notNull(),
    fees: real("fees").notNull(),
    netPnl: real("net_pnl").notNull(),
    executionCount: integer("execution_count").notNull(),
    executionIdsJson: text("execution_ids_json").notNull(),
    exitsJson: text("exits_json").notNull(),
    durationMs: integer("duration_ms"),
    // ---- annotations (user-owned, preserved across rebuilds) ----
    notes: text("notes"),
    tagsJson: text("tags_json"),
    mistakesJson: text("mistakes_json"),
    playbookId: text("playbook_id"),
    rating: integer("rating"),
    stopLoss: real("stop_loss"),
    profitTarget: real("profit_target"),
    reviewedAt: text("reviewed_at"),
    /** Plan discipline, judged apart from the result: null = not judged yet. */
    followedPlan: integer("followed_plan", { mode: "boolean" }),
    /** One honest word for the state of mind going in. */
    emotion: text("emotion"),
    /** The trader's own read of the market: Trend up, Trend down, Range, Seek & Destroy. */
    marketPhase: text("market_phase"),
    /** WB-23: waited | forced | unsure. Review annotation, survives the rebuild like the fields above. */
    entryType: text("entry_type"),
    /** PKG-14 inline review: followed_won | followed_lost | broke_lost | broke_won, set on review. */
    processOutcomeQuadrant: text("process_outcome_quadrant"),
    /** The main mistake (first mistake tag); empty when the plan was followed. */
    errorCategory: text("error_category"),
    /** Process note 1..4 (1 = off plan, 4 = by the book). */
    planAdherenceScore: integer("plan_adherence_score"),
    inlineReviewedAt: text("inline_reviewed_at"),
  },
  (table) => [
    index("trades_account_closed").on(table.accountId, table.closedAt),
    index("trades_symbol").on(table.symbol),
    index("trades_opened").on(table.openedAt),
    index("trades_account_opened").on(table.accountId, table.openedAt),
  ],
);

export const journalDays = sqliteTable("journal_days", {
  /** "YYYY-MM-DD" in the journal's display timezone. */
  date: text("date").primaryKey(),
  note: text("note").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const folders = sqliteTable("folders", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["system", "user"] })
    .notNull()
    .default("user"),
  createdAt: text("created_at").notNull(),
});

export const notes = sqliteTable(
  "notes",
  {
    id: text("id").primaryKey(),
    folderId: text("folder_id").notNull(),
    title: text("title").notNull().default(""),
    content: text("content").notNull().default(""),
    tagsJson: text("tags_json"),
    /** Optional anchors back into the journal. */
    tradeKey: text("trade_key"),
    dayDate: text("day_date"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("notes_folder").on(table.folderId)],
);

export const playbooks = sqliteTable("playbooks", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** JSON array of rule strings — the checklist. */
  rulesJson: text("rules_json").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
  /** long | short | both (WB-29). */
  direction: text("direction").notNull().default("both"),
  marketRegime: text("market_regime").notNull().default(""),
  prerequisitesJson: text("prerequisites_json").notNull().default("[]"),
  triggersJson: text("triggers_json").notNull().default("[]"),
  entryRule: text("entry_rule").notNull().default(""),
  stopRule: text("stop_rule").notNull().default(""),
  targetsRule: text("targets_rule").notNull().default(""),
  managementRule: text("management_rule").notNull().default(""),
  invalidation: text("invalidation").notNull().default(""),
  mistakesJson: text("mistakes_json").notNull().default("[]"),
  source: text("source").notNull().default(""),
  /** Clean reps to aim for (WB-32). */
  repGoal: integer("rep_goal").notNull().default(100),
  rulesChangedAt: text("rules_changed_at"),
  /** Pinned as the 12-week focus setup (WB-06 / B-102). */
  isFocusSetup: integer("is_focus_setup", { mode: "boolean" }).notNull().default(false),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const attachments = sqliteTable("attachments", {
  id: text("id").primaryKey(),
  ownerType: text("owner_type").notNull(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: blob("data", { mode: "buffer" }).notNull(),
  createdAt: text("created_at").notNull(),
});
export const noteTemplates = sqliteTable("note_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  content: text("content").notNull(),
});
export const tradeRuleChecks = sqliteTable("trade_rule_checks", {
  id: text("id").primaryKey(),
  tradeKey: text("trade_key").notNull(),
  playbookId: text("playbook_id").notNull(),
  rule: text("rule").notNull(),
  followed: integer("followed", { mode: "boolean" }).notNull(),
});
export const progressRules = sqliteTable("progress_rules", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  stage: text("stage").notNull(),
  weekdaysJson: text("weekdays_json").notNull(),
  createdAt: text("created_at").notNull(),
  archivedAt: text("archived_at"),
});
export const progressChecks = sqliteTable("progress_checks", {
  id: text("id").primaryKey(),
  ruleId: text("rule_id").notNull(),
  date: text("date").notNull(),
  done: integer("done", { mode: "boolean" }).notNull(),
});
export const missedTrades = sqliteTable("missed_trades", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  direction: text("direction").notNull(),
  observedAt: text("observed_at").notNull(),
  playbookId: text("playbook_id"),
  entry: real("entry"),
  stop: real("stop"),
  target: real("target"),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  archivedAt: text("archived_at"),
});

/** Learn page: one row per unit or card the user has touched. Content lives in knowledge/curriculum.json. */
export const learnProgress = sqliteTable(
  "learn_progress",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    itemId: text("item_id").notNull(),
    status: text("status").notNull().default("open"),
    anchorDate: text("anchor_date"),
    stage: integer("stage").notNull().default(0),
    dueDate: text("due_date"),
    lastReviewDate: text("last_review_date"),
    lastAnswer: text("last_answer"),
    goodStreak: integer("good_streak").notNull().default(0),
    doneAt: text("done_at"),
    replayHits: integer("replay_hits"),
    replayTotal: integer("replay_total"),
    exerciseJson: text("exercise_json").notNull().default("{}"),
    teachBack: text("teach_back").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("learn_progress_item").on(t.kind, t.itemId),
    index("learn_progress_due").on(t.kind, t.dueDate),
  ],
);

/** Positions list read from a local CSV/TSV, pasted sheet or IBKR statement. Never fetched from a broker. */
export const positionsSnapshots = sqliteTable(
  "positions_snapshots",
  {
    id: text("id").primaryKey(),
    source: text("source").notNull(),
    fileName: text("file_name").notNull().default(""),
    accountId: text("account_id"),
    asOf: text("as_of").notNull(),
    totalMarketValue: real("total_market_value"),
    totalUnrealizedPnl: real("total_unrealized_pnl"),
    rawMetaJson: text("raw_meta_json").notNull().default("{}"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("positions_snapshots_as_of").on(t.asOf)],
);

export const positionRows = sqliteTable(
  "position_rows",
  {
    id: text("id").primaryKey(),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => positionsSnapshots.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    assetClass: text("asset_class").notNull().default(""),
    side: text("side").notNull(),
    quantity: real("quantity").notNull(),
    avgCost: real("avg_cost"),
    markPrice: real("mark_price"),
    marketValue: real("market_value"),
    unrealizedPnl: real("unrealized_pnl"),
    currency: text("currency").notNull().default(""),
    weightPct: real("weight_pct"),
  },
  (t) => [index("position_rows_snapshot").on(t.snapshotId)],
);

/** Replay backtest sessions — separate from accounts, so they never reach journal stats. */
export const backtestSessions = sqliteTable("backtest_sessions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  symbol: text("symbol").notNull(),
  contract: text("contract").notNull(),
  startBalance: real("start_balance").notNull(),
  /** Buying power = balance × leverage caps the contracts per trade. */
  leverage: real("leverage").notNull().default(20),
  riskPct: real("risk_pct").notNull().default(1),
  startAt: integer("start_at").notNull(),
  /** Replay head (ms) to resume from. */
  cursorAt: integer("cursor_at"),
  timeframe: text("timeframe").notNull().default("5m"),
  notes: text("notes").notNull().default(""),
  /** Prop-challenge rules to test the session against; null = none. */
  challengeJson: text("challenge_json"),
  /** Practice scenario id (lib/backtest-practice SCENARIOS); "" = free practice. */
  scenario: text("scenario").notNull().default(""),
  /** "classic" = round-turn commission + spread; "realistic" = lib/backtest-engine bps fees + slippage. */
  fillModel: text("fill_model").notNull().default("classic"),
  /** Taker fee in basis points of the notional (realistic model). */
  feeBps: real("fee_bps").notNull().default(4.5),
  makerFeeBps: real("maker_fee_bps").notNull().default(1.5),
  /** Adverse ticks on market, stop and manual fills (realistic model). */
  slippageTicks: real("slippage_ticks").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const backtestTrades = sqliteTable("backtest_trades", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => backtestSessions.id, { onDelete: "cascade" }),
  contract: text("contract").notNull(),
  direction: text("direction").notNull(),
  orderType: text("order_type").notNull(),
  contracts: integer("contracts").notNull(),
  entry: real("entry").notNull(),
  stop: real("stop").notNull(),
  target: real("target"),
  exit: real("exit").notNull(),
  entryAt: integer("entry_at").notNull(),
  exitAt: integer("exit_at").notNull(),
  exitReason: text("exit_reason").notNull(),
  /** Net of commission. */
  pnl: real("pnl").notNull(),
  /** Before commission and fees; null for trades saved before the engine columns. */
  grossPnl: real("gross_pnl"),
  commission: real("commission").notNull(),
  r: real("r").notNull(),
  mfeR: real("mfe_r").notNull(),
  maeR: real("mae_r").notNull(),
  timeframe: text("timeframe").notNull(),
  playbookId: text("playbook_id"),
  bias: text("bias").notNull().default(""),
  notes: text("notes").notNull().default(""),
  mistakes: text("mistakes").notNull().default(""),
  learnings: text("learnings").notNull().default(""),
  /** Why the trade was taken, written after it, when no mistake is obvious yet. */
  thoughts: text("thoughts").notNull().default(""),
  /** Partial closes of a take-profit ladder, [{price, qty, at, reason}]; null = one exit. */
  exitsJson: text("exits_json"),
  emotion: text("emotion"),
  followedPlan: integer("followed_plan", { mode: "boolean" }),
  /** Practice trade shown as a reference example on its playbook (the trade stays here). */
  isReference: integer("is_reference", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

/** Derived market-data estimates; journal fills remain authoritative. */
export const tradeExcursions = sqliteTable("trade_excursions", {
  tradeKey: text("trade_key")
    .primaryKey()
    .references(() => trades.key, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  provider: text("provider").notNull(),
  symbol: text("symbol").notNull(),
  resolution: text("resolution").notNull(),
  fetchedAt: text("fetched_at").notNull(),
  estimateJson: text("estimate_json").notNull(),
});

/** User-supplied market candles, separate from execution imports and journal exports. */
export const marketCsvDatasets = sqliteTable("market_csv_datasets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  symbol: text("symbol").notNull(),
  resolution: text("resolution").notNull(),
  currency: text("currency").notNull(),
  priceBasis: text("price_basis").notNull(),
  barsJson: text("bars_json").notNull(),
  barCount: integer("bar_count").notNull(),
  firstTime: integer("first_time").notNull(),
  lastTime: integer("last_time").notNull(),
  importedAt: text("imported_at").notNull(),
});

/** User-maintained prop account attempts and actual cash flows, never journal P&L. */
export const propAccounts = sqliteTable("prop_accounts", {
  id: text("id").primaryKey(),
  firm: text("firm").notNull(),
  name: text("name").notNull(),
  program: text("program").notNull(),
  status: text("status").notNull(),
  currency: text("currency").notNull(),
  sizeMinor: integer("size_minor"),
  parentId: text("parent_id").references((): AnySQLiteColumn => propAccounts.id),
  journalAccountId: text("journal_account_id").references(() => accounts.id, {
    onDelete: "set null",
  }),
  openedOn: text("opened_on").notNull(),
  closedOn: text("closed_on"),
  renewalOn: text("renewal_on"),
  renewalMinor: integer("renewal_minor"),
  notes: text("notes").notNull().default(""),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  revision: integer("revision").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
export const propEntries = sqliteTable(
  "prop_entries",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").references(() => propAccounts.id),
    firm: text("firm").notNull(),
    kind: text("kind").notNull(),
    category: text("category").notNull(),
    currency: text("currency").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    splitBps: integer("split_bps").notNull(),
    feeMinor: integer("fee_minor").notNull(),
    occurredOn: text("occurred_on").notNull(),
    dueOn: text("due_on"),
    status: text("status").notNull(),
    parentId: text("parent_id").references((): AnySQLiteColumn => propEntries.id),
    reference: text("reference").notNull().default(""),
    notes: text("notes").notNull().default(""),
    voided: integer("voided", { mode: "boolean" }).notNull().default(false),
    revision: integer("revision").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("prop_entries_account_date").on(table.accountId, table.occurredOn),
    index("prop_entries_date").on(table.occurredOn),
  ],
);
export const propReceipts = sqliteTable(
  "prop_receipts",
  {
    id: text("id").primaryKey(),
    payoutId: text("payout_id")
      .notNull()
      .references(() => propEntries.id),
    kind: text("kind").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    occurredOn: text("occurred_on").notNull(),
    reference: text("reference").notNull().default(""),
    notes: text("notes").notNull().default(""),
    voided: integer("voided", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("prop_receipts_payout").on(table.payoutId)],
);
export const propAudit = sqliteTable(
  "prop_audit",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json").notNull(),
    reason: text("reason").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("prop_audit_entity").on(table.entityType, table.entityId)],
);

export const tradePlans = sqliteTable("trade_plans", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  direction: text("direction", { enum: ["long", "short"] }).notNull(),
  status: text("status", {
    enum: ["planned", "executed", "not_triggered", "missed", "cancelled"],
  })
    .notNull()
    .default("planned"),
  accountId: text("account_id"),
  playbookId: text("playbook_id"),
  plannedAt: text("planned_at").notNull(),
  timeframe: text("timeframe").notNull().default(""),
  entry: real("entry"),
  stop: real("stop"),
  target: real("target"),
  size: real("size"),
  /** Manual risk in $; null means "derive from size × point value". */
  riskAmount: real("risk_amount"),
  thesis: text("thesis").notNull().default(""),
  confluencesJson: text("confluences_json").notNull().default("[]"),
  /** [{ if, then }] */
  scenariosJson: text("scenarios_json").notNull().default("[]"),
  invalidation: text("invalidation").notNull().default(""),
  management: text("management").notNull().default(""),
  emotion: text("emotion").notNull().default(""),
  /** Rule texts ticked before execution. */
  checkedJson: text("checked_json").notNull().default("[]"),
  marketPhase: text("market_phase").notNull().default(""),
  tradeKey: text("trade_key"),
  followedPlan: integer("followed_plan", { mode: "boolean" }),
  review: text("review").notNull().default(""),
  title: text("title").notNull().default(""),
  horizon: text("horizon", { enum: ["daily", "weekly"] })
    .notNull()
    .default("daily"),
  setupType: text("setup_type").notNull().default(""),
  indicators: text("indicators").notNull().default(""),
  /** [{ price, closePct?, note? }] any length; `target` mirrors the first row. */
  targetsJson: text("targets_json").notNull().default("[]"),
  /** [{ when, action, price?, pct?, note? }] any length, in order. */
  stepsJson: text("steps_json").notNull().default("[]"),
  /** { [mindQuestionId]: answer } */
  mindJson: text("mind_json").notNull().default("{}"),
  mindSkip: text("mind_skip").notNull().default(""),
  /** Required for not_triggered / missed / cancelled. */
  outcomeReason: text("outcome_reason").notNull().default(""),
  /** Set when the plan is finished: from then on it is the read-only execution view. */
  readyAt: text("ready_at"),
  /** Why the plan may exceed the risk cap (rulebook, WB-01). Any text lifts the Execute block. */
  riskOverride: text("risk_override").notNull().default(""),
  /** WB-17: [{ at, kind, answers, allowed, newRiskUsd? }] one entry per add or partial check. */
  addChecksJson: text("add_checks_json").notNull().default("[]"),
  /** WB-07: the context, one point per line. */
  context: text("context").notNull().default(""),
  /** WB-07: what has to happen before the entry. */
  trigger: text("trigger").notNull().default(""),
  /** WB-07: after the trade, what happened. */
  whatHappened: text("what_happened").notNull().default(""),
  /** WB-08: the range the entry is placed in. */
  rangeHigh: real("range_high"),
  rangeLow: real("range_low"),
  rangeTf: text("range_tf").notNull().default(""),
  /** WB-10: [{ label, price?, priceTo?, note? }] */
  levelsJson: text("levels_json").notNull().default("[]"),
  /** WB-12 / B-102: { plus4r, missed, against, over_risked, stop_taken } written before entry. */
  reactionsJson: text("reactions_json").notNull().default("{}"),
  /** WB-13: market, limit, stop_limit or oco; empty = not set. */
  orderType: text("order_type").notNull().default(""),
  activation: text("activation").notNull().default(""),
  alertsSet: integer("alerts_set", { mode: "boolean" }).notNull().default(false),
  /** WB-14: upside_failure, upside_capped, downside_failure, downside_defended or empty. */
  cvdRead: text("cvd_read").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** One context note per asset and period (a day or an ISO week). */
export const assetOutlooks = sqliteTable(
  "asset_outlooks",
  {
    id: text("id").primaryKey(),
    asset: text("asset").notNull(),
    horizon: text("horizon", { enum: ["daily", "weekly"] }).notNull(),
    period: text("period").notNull(),
    context: text("context").notNull().default(""),
    /** The trader's read of the market for this asset and period; new plans inherit it. */
    marketPhase: text("market_phase").notNull().default(""),
    /** WB-25: the big and the inner range, the read, and the scenario that ends the picture. */
    bigHigh: real("big_high"),
    bigLow: real("big_low"),
    innerHigh: real("inner_high"),
    innerLow: real("inner_low"),
    readJson: text("read_json").notNull().default("[]"),
    validUntil: text("valid_until").notNull().default(""),
    invalidationJson: text("invalidation_json").notNull().default("[]"),
    entryZone: text("entry_zone").notNull().default(""),
    /** WB-33 to WB-35: an id from the fixed state list of this asset (market-rules.ts). */
    state: text("state").notNull().default(""),
    keyLevel: real("key_level"),
    /** WB-42: Wyckoff phase (accumulation, markup, distribution, markdown) and the re-entry flag. */
    wyckoffPhase: text("wyckoff_phase").notNull().default(""),
    backInsideRange: integer("back_inside_range", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("asset_outlooks_key").on(table.asset, table.horizon, table.period)],
);

/** WB-24: the type of one week (comma list of ids), its own risk and trade cap. */
export const weekPlans = sqliteTable("week_plans", {
  weekStart: text("week_start").primaryKey(),
  weekType: text("week_type").notNull().default("normal"),
  riskPct: real("risk_pct"),
  maxTrades: integer("max_trades"),
  note: text("note").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/** WB-33 to WB-35: the decision on a rule from knowledge/market-rules.json; no row = draft. */
export const marketRuleStatus = sqliteTable("market_rule_status", {
  ruleId: text("rule_id").primaryKey(),
  status: text("status", { enum: ["draft", "approved", "rejected"] })
    .notNull()
    .default("draft"),
  decidedAt: text("decided_at").notNull(),
  note: text("note").notNull().default(""),
});

/** "I saw this" (worked 0) and "It worked" (worked 1) taps on a rule hint. */
export const marketRuleObs = sqliteTable("market_rule_obs", {
  id: text("id").primaryKey(),
  ruleId: text("rule_id").notNull(),
  date: text("date").notNull(),
  symbol: text("symbol").notNull().default(""),
  worked: integer("worked").notNull().default(0),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const marketEvents = sqliteTable("market_events", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  date: text("date").notNull(),
  expectation: text("expectation").notNull().default(""),
  reaction: text("reaction").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const importUploads = sqliteTable("import_uploads", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  format: text("format").notNull(),
  inserted: integer("inserted").notNull(),
  duplicates: integer("duplicates").notNull(),
  beforeWatermark: integer("before_watermark").notNull(),
  manualMatches: integer("manual_matches").notNull(),
  /** The account's watermark when this upload was screened. */
  watermark: text("watermark"),
  fromTime: text("from_time"),
  toTime: text("to_time"),
  /** Hand entries this upload replaced, with their journaling, so an undo restores them. */
  replacedJson: text("replaced_json").notNull().default('{"executions":[],"trades":[]}'),
  createdAt: text("created_at").notNull(),
});

/** Each week as the journal saw it: its USD high-impact releases and week types (NFP, CPI…). */
export const newsWeeks = sqliteTable("news_weeks", {
  weekStart: text("week_start").primaryKey(),
  typesJson: text("types_json").notNull(),
  eventsJson: text("events_json").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

/**
 * The daily mentor routine the trader writes himself: before the session (bias, levels, max
 * trades, his read of the market) and after it (Stefan B's three questions).
 */
export const sessionRoutines = sqliteTable("session_routines", {
  date: text("date").primaryKey(),
  bias: text("bias").notNull().default(""),
  levels: text("levels").notNull().default(""),
  maxTrades: integer("max_trades"),
  phase: text("phase").notNull().default(""),
  followed: integer("followed", { mode: "boolean" }),
  emotion: text("emotion").notNull().default(""),
  tomorrow: text("tomorrow").notNull().default(""),
  /** WB-20: green | yellow | red, an optional reason, and the read of the day: clear | mixed | unclear. */
  stateBefore: text("state_before").notNull().default(""),
  stateReason: text("state_reason").notNull().default(""),
  clarity: text("clarity").notNull().default(""),
  /** WB-21: "if X then Y" and the day's own risk limit in $ (overrides the rulebook daily loss). */
  scenarios: text("scenarios").notNull().default(""),
  maxRisk: real("max_risk"),
  /** WB-22: where the plan broke, and whether a day without trades was waited out. */
  planBreak: text("plan_break").notNull().default(""),
  notradeWaited: integer("notrade_waited", { mode: "boolean" }),
  notradeNote: text("notrade_note").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/** WB-26/27, WB-43 b: weekly reflection answers. Never sent to the AI. */
export const reflectionEntries = sqliteTable(
  "reflection_entries",
  {
    id: text("id").primaryKey(),
    scope: text("scope", { enum: ["week", "month"] }).notNull(),
    /** "2026-W48" for a week, "2026-11" for a month */
    periodKey: text("period_key").notNull(),
    questionKey: text("question_key").notNull(),
    answer: text("answer").notNull().default(""),
    choice: text("choice"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("reflection_entries_key").on(t.scope, t.periodKey, t.questionKey)],
);
