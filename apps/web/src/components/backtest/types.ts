import type { ContractCode, Direction, ExitReason, OrderType } from "@/lib/backtest";

/** Row shapes of /api/backtest — kept apart from journal trades on purpose. */
export interface BacktestSession {
  id: string;
  name: string;
  symbol: string;
  contract: ContractCode;
  startBalance: number;
  leverage: number;
  riskPct: number;
  startAt: number;
  cursorAt: number | null;
  timeframe: string;
  notes: string;
  /** Prop-challenge rules (JSON of lib/prop-challenge Challenge) or null */
  challengeJson: string | null;
  /** Practice scenario id, "" = free practice */
  scenario: string;
  /** "classic" = round-turn costs, "realistic" = bps fees + slippage (lib/backtest-engine) */
  fillModel?: "classic" | "realistic";
  feeBps?: number;
  makerFeeBps?: number;
  slippageTicks?: number;
  createdAt: string;
  updatedAt: string;
}

export interface BacktestSessionSummary extends BacktestSession {
  trades: number;
  netPnl: number;
}

export interface BacktestTrade {
  id: string;
  sessionId: string;
  contract: ContractCode;
  direction: Direction;
  orderType: OrderType;
  contracts: number;
  entry: number;
  stop: number;
  target: number | null;
  exit: number;
  entryAt: number;
  exitAt: number;
  exitReason: ExitReason;
  pnl: number;
  /** before fees; null for trades saved before the engine columns */
  grossPnl?: number | null;
  commission: number;
  r: number;
  mfeR: number;
  maeR: number;
  timeframe: string;
  playbookId: string | null;
  bias: string;
  notes: string;
  mistakes: string;
  learnings: string;
  thoughts?: string;
  exitsJson?: string | null;
  emotion?: string | null;
  followedPlan?: boolean | null;
  /** shown as an example on its playbook */
  isReference?: boolean;
  createdAt: string;
}

/** What the replay sends when a position closes; the server derives P&L and R. */
export interface ClosedTradeInput {
  direction: Direction;
  orderType: OrderType;
  contracts: number;
  entry: number;
  /** The initial stop — R is measured against it even after a move to break-even. */
  stop: number;
  target: number | null;
  exit: number;
  /** partial closes (take-profit ladder); `exit` is their size-weighted average */
  exits?: { price: number; qty: number; at: number; reason: string }[];
  entryAt: number;
  exitAt: number;
  exitReason: ExitReason;
  mfePts: number;
  maePts: number;
  timeframe: string;
  bias: string;
  notes: string;
}

// Replay trainer: a take-profit, a resting order, an open position and the trade awaiting its review
/** One take-profit: its price, the share of the size it closes, and once hit, its fill. */
export type Target = {
  price: number;
  pct: number;
  /** a moved target only counts on bars after the move */
  since: number;
  filled?: { price: number; at: number };
};
export type Pending = {
  dir: Direction;
  type: "limit" | "stop";
  price: number;
  sl: number;
  targets: Target[];
  contracts: number;
  placedAt: number;
  /** Size follows the 1R budget when entry/SL are dragged (false = typed manually). */
  autoSize: boolean;
  bias: string;
  notes: string;
};
export type Pos = {
  dir: Direction;
  orderType: OrderType;
  entry: number;
  sl: number;
  targets: Target[];
  contracts: number;
  entryAt: number;
  slSince: number;
  /** Initial stop — R stays measured against it after a move to break-even. */
  stop0: number;
  bias: string;
  notes: string;
};
export type LastTrade = {
  input: ClosedTradeInput;
  pnl: number;
  r: number;
  id: string | null;
  error: string;
};
