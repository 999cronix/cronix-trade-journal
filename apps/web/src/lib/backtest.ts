/**
 * Backtest engine helpers: contract specs, risk sizing, order fills, bracket
 * resolution and the strategy report. Pure functions — the replay UI feeds them
 * the revealed 1-minute bars, so nothing here can see past the replay head.
 * Backtest trades live in their own tables and never touch the journal's trades.
 */

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type Direction = "LONG" | "SHORT";
export type OrderType = "market" | "limit" | "stop";
export type ExitReason = "stop" | "target" | "manual";

/**
 * What can be traded against the replay data: CME index futures on US100 / US500 and
 * gold (XAUUSD) in lots of 100 oz, as at a CFD broker. `commission` is the round turn per
 * contract or lot; `spread` is in price, so its dollar cost grows with the size.
 */
export const CONTRACTS = {
  NQ: {
    symbol: "US100",
    pointValue: 20,
    label: "NQ · E-mini Nasdaq",
    tick: 0.25,
    step: 1,
    commission: 4.5,
    spread: 0.25,
    unit: "Kontrakte",
  },
  MNQ: {
    symbol: "US100",
    pointValue: 2,
    label: "MNQ · Micro Nasdaq",
    tick: 0.25,
    step: 1,
    commission: 1.5,
    spread: 0.25,
    unit: "Kontrakte",
  },
  ES: {
    symbol: "US500",
    pointValue: 50,
    label: "ES · E-mini S&P",
    tick: 0.25,
    step: 1,
    commission: 4.5,
    spread: 0.25,
    unit: "Kontrakte",
  },
  MES: {
    symbol: "US500",
    pointValue: 5,
    label: "MES · Micro S&P",
    tick: 0.25,
    step: 1,
    commission: 1.5,
    spread: 0.25,
    unit: "Kontrakte",
  },
  XAU: {
    symbol: "XAUUSD",
    pointValue: 100,
    label: "XAUUSD · Gold, 1 Lot = 100 oz",
    tick: 0.01,
    step: 0.01,
    commission: 7,
    spread: 0.2,
    unit: "Lots",
  },
} as const;
export type ContractCode = keyof typeof CONTRACTS;
export type ContractSpec = (typeof CONTRACTS)[ContractCode];
export const isContract = (value: unknown): value is ContractCode =>
  typeof value === "string" && value in CONTRACTS;
/** Dollars one contract or lot costs to trade: round-turn commission plus the spread. */
export const costPerUnit = (spec: ContractSpec) => spec.commission + spec.spread * spec.pointValue;
export const roundTick = (price: number, tick: number) =>
  Number((Math.round(price / tick) * tick).toFixed(4));
/** Down to the size step (whole contracts, 0.01 lots), without float dust. */
export const floorStep = (qty: number, step: number) =>
  Number((Math.floor(qty / step + 1e-9) * step).toFixed(4));
export const isStep = (qty: number, step: number) =>
  qty > 0 && Math.abs(qty / step - Math.round(qty / step)) < 1e-9;
/**
 * Stop that closes the trade at net zero after costs: the entry moved by the costs, rounded
 * away from the entry to the tick so a break-even exit never ends as a small loss.
 */
export function breakEvenStop(dir: Direction, entry: number, spec: ContractSpec) {
  const pts = Math.ceil(costPerUnit(spec) / spec.pointValue / spec.tick - 1e-9) * spec.tick;
  return Number((dir === "LONG" ? entry + pts : entry - pts).toFixed(4));
}

/** Contracts (or lots, in `step`s) whose stop-out loses at most `riskPct` of `balance`. */
export function contractsForRisk(
  balance: number,
  riskPct: number,
  entry: number,
  stop: number,
  pointValue: number,
  step = 1,
): number {
  const perContract = Math.abs(entry - stop) * pointValue;
  if (!(perContract > 0) || !(balance > 0) || !(riskPct > 0)) return 0;
  return floorStep((balance * riskPct) / 100 / perContract, step);
}

/** Most contracts the account can hold: notional ≤ balance × leverage. */
export function contractsForLeverage(
  balance: number,
  leverage: number,
  price: number,
  pointValue: number,
  step = 1,
): number {
  const notional = price * pointValue;
  if (!(notional > 0) || !(balance > 0) || !(leverage > 0)) return 0;
  return floorStep((balance * leverage) / notional, step);
}

/**
 * Where a resting order fills inside `bar`, or null. A bar that opens through
 * the level fills at the open (gap), like a real stop or marketable limit.
 */
export function fillPrice(dir: Direction, type: OrderType, price: number, bar: Candle) {
  const buy = dir === "LONG";
  if (type === "limit") {
    if (buy ? bar.low > price : bar.high < price) return null;
    return buy ? Math.min(price, bar.open) : Math.max(price, bar.open);
  }
  if (type === "stop") {
    if (buy ? bar.high < price : bar.low > price) return null;
    return buy ? Math.max(price, bar.open) : Math.min(price, bar.open);
  }
  return bar.open;
}

export interface OpenPosition {
  dir: Direction;
  entry: number;
  stop: number;
  target: number | null;
  entryAt: number;
  /** A moved stop/target only counts on bars after the move (no retroactive exits). */
  stopSince: number;
  targetSince: number;
}

export interface Walk {
  exit: { price: number; at: number; reason: ExitReason } | null;
  /** Best and worst excursion in points from entry, up to the exit or the last bar. */
  mfe: number;
  mae: number;
}

/**
 * Walks bars after entry and returns the first stop/target touch. When one bar
 * reaches both, the stop wins — the conservative reading of an unknown intrabar path.
 */
export function walkPosition(pos: OpenPosition, bars: readonly Candle[]): Walk {
  const long = pos.dir === "LONG";
  let mfe = 0;
  let mae = 0;
  for (const bar of bars) {
    if (bar.timestamp <= pos.entryAt) continue;
    const stopHit =
      bar.timestamp > pos.stopSince && (long ? bar.low <= pos.stop : bar.high >= pos.stop);
    const targetValid =
      pos.target !== null && (long ? pos.target > pos.entry : pos.target < pos.entry);
    const targetHit =
      targetValid &&
      bar.timestamp > pos.targetSince &&
      (long ? bar.high >= pos.target! : bar.low <= pos.target!);
    if (stopHit) {
      const price = long ? Math.min(pos.stop, bar.open) : Math.max(pos.stop, bar.open);
      mae = Math.max(mae, long ? pos.entry - price : price - pos.entry);
      return { exit: { price, at: bar.timestamp, reason: "stop" }, mfe, mae };
    }
    if (targetHit) {
      const price = long ? Math.max(pos.target!, bar.open) : Math.min(pos.target!, bar.open);
      mfe = Math.max(mfe, long ? price - pos.entry : pos.entry - price);
      return { exit: { price, at: bar.timestamp, reason: "target" }, mfe, mae };
    }
    mfe = Math.max(mfe, long ? bar.high - pos.entry : pos.entry - bar.low);
    mae = Math.max(mae, long ? pos.entry - bar.low : bar.high - pos.entry);
  }
  return { exit: null, mfe, mae };
}

/** One take-profit of a ladder: its price, the size it closes, and fixed once it filled. */
export interface LadderTarget {
  price: number;
  qty: number;
  /** a moved target only counts on bars after the move */
  since: number;
  filled?: { price: number; at: number };
}
export interface Ladder {
  dir: Direction;
  entry: number;
  stop: number;
  stopSince: number;
  entryAt: number;
  contracts: number;
  targets: LadderTarget[];
}
export interface LadderWalk {
  /** targets that filled on these bars (index into `targets`) */
  fills: { index: number; price: number; at: number }[];
  /** the rest closed by the stop, or everything closed by the last target */
  exit: { price: number; at: number; reason: ExitReason } | null;
  mfe: number;
  mae: number;
}

/**
 * Splits a size over take-profits by percent, in the contract's size steps; the last target
 * takes what rounding left over when the percents add up to 100. A target that gets nothing
 * returns 0, so the ticket can refuse it.
 */
export function splitTargets(contracts: number, pcts: number[], step: number): number[] {
  const out = pcts.map((p) => floorStep((contracts * p) / 100, step));
  const total = pcts.reduce((a, b) => a + b, 0);
  if (Math.abs(total - 100) < 1e-9 && out.length) {
    const others = out.slice(0, -1).reduce((a, b) => a + b, 0);
    out[out.length - 1] = Number((contracts - others).toFixed(4));
  }
  return out;
}

/**
 * Walks bars after entry through a ladder of take-profits. Filled targets stay as they filled;
 * open ones fill in bar order, the rest of the size closes at the stop. When one bar reaches
 * the stop and a target, the stop wins, as in walkPosition.
 */
export function walkLadder(pos: Ladder, bars: readonly Candle[]): LadderWalk {
  const long = pos.dir === "LONG";
  const done = new Map(pos.targets.flatMap((t, i) => (t.filled ? [[i, t.filled] as const] : [])));
  const fills: LadderWalk["fills"] = [];
  const openQty = () =>
    pos.contracts - pos.targets.reduce((sum, t, i) => sum + (done.has(i) ? t.qty : 0), 0);
  let mfe = 0;
  let mae = 0;
  const lastFill = () => Math.max(pos.entryAt, ...[...done.values()].map((f) => f.at));
  for (const bar of bars) {
    if (bar.timestamp <= pos.entryAt) continue;
    const stopHit =
      bar.timestamp > pos.stopSince && (long ? bar.low <= pos.stop : bar.high >= pos.stop);
    if (stopHit && openQty() > 1e-9) {
      const price = long ? Math.min(pos.stop, bar.open) : Math.max(pos.stop, bar.open);
      mae = Math.max(mae, long ? pos.entry - price : price - pos.entry);
      return { fills, exit: { price, at: bar.timestamp, reason: "stop" }, mfe, mae };
    }
    pos.targets.forEach((t, i) => {
      if (done.has(i) || t.qty <= 0 || bar.timestamp <= t.since) return;
      const valid = long ? t.price > pos.entry : t.price < pos.entry;
      if (!valid || !(long ? bar.high >= t.price : bar.low <= t.price)) return;
      const price = long ? Math.max(t.price, bar.open) : Math.min(t.price, bar.open);
      const fill = { price, at: bar.timestamp };
      done.set(i, fill);
      fills.push({ index: i, ...fill });
    });
    mfe = Math.max(mfe, long ? bar.high - pos.entry : pos.entry - bar.low);
    mae = Math.max(mae, long ? pos.entry - bar.low : bar.high - pos.entry);
    if (openQty() <= 1e-9) {
      const last = [...done.values()].sort((a, b) => b.at - a.at)[0]!;
      return { fills, exit: { price: last.price, at: lastFill(), reason: "target" }, mfe, mae };
    }
  }
  return { fills, exit: null, mfe, mae };
}

/** Size-weighted average exit of partial closes, so one trade row carries the right P&L. */
export const averageExit = (closes: { price: number; qty: number }[]) => {
  const qty = closes.reduce((a, c) => a + c.qty, 0);
  return qty ? closes.reduce((a, c) => a + c.price * c.qty, 0) / qty : 0;
};

/** Net dollar P&L after the round-turn costs per contract (commission and spread). */
export function tradePnl(
  dir: Direction,
  entry: number,
  exit: number,
  contracts: number,
  pointValue: number,
  commissionPerContract: number,
) {
  const points = dir === "LONG" ? exit - entry : entry - exit;
  const commission = commissionPerContract * contracts;
  return {
    gross: points * contracts * pointValue,
    commission,
    net: points * contracts * pointValue - commission,
  };
}

export interface ReportTrade {
  direction: Direction;
  pnl: number;
  r: number;
  exitAt: number;
}

export interface ReportSide {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  avgR: number;
  totalR: number;
  largestWin: number;
  largestLoss: number;
}

export interface StrategyReport {
  all: ReportSide;
  long: ReportSide;
  short: ReportSide;
  startBalance: number;
  endBalance: number;
  returnPct: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  maxConsecutiveLosses: number;
  /** Balance after each trade, in exit order, starting with the opening balance. */
  equity: { at: number; balance: number }[];
}

function side(trades: readonly ReportTrade[]): ReportSide {
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);
  const totalR = trades.reduce((s, t) => s + t.r, 0);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    netPnl: grossProfit - grossLoss,
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    avgWin: wins.length ? grossProfit / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    avgR: trades.length ? totalR / trades.length : 0,
    totalR,
    largestWin: Math.max(0, ...wins.map((t) => t.pnl)),
    largestLoss: Math.min(0, ...losses.map((t) => t.pnl)),
  };
}

/** TradingView-style strategy summary over closed backtest trades. */
export function strategyReport(
  input: readonly ReportTrade[],
  startBalance: number,
): StrategyReport {
  const trades = [...input].sort((a, b) => a.exitAt - b.exitAt);
  let balance = startBalance;
  let peak = startBalance;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let streak = 0;
  let maxConsecutiveLosses = 0;
  const equity = [{ at: trades[0]?.exitAt ?? 0, balance }];
  for (const t of trades) {
    balance += t.pnl;
    equity.push({ at: t.exitAt, balance });
    peak = Math.max(peak, balance);
    maxDrawdown = Math.max(maxDrawdown, peak - balance);
    if (peak > 0) maxDrawdownPct = Math.max(maxDrawdownPct, (peak - balance) / peak);
    streak = t.pnl < 0 ? streak + 1 : 0;
    maxConsecutiveLosses = Math.max(maxConsecutiveLosses, streak);
  }
  return {
    all: side(trades),
    long: side(trades.filter((t) => t.direction === "LONG")),
    short: side(trades.filter((t) => t.direction === "SHORT")),
    startBalance,
    endBalance: balance,
    returnPct: startBalance > 0 ? (balance - startBalance) / startBalance : 0,
    maxDrawdown,
    maxDrawdownPct,
    maxConsecutiveLosses,
    equity,
  };
}
