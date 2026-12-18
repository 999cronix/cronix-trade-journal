/**
 * Order-matching engine and session metrics of the backtester. Pure and deterministic: no clock,
 * no randomness, no I/O. It builds on lib/backtest (candles, fillPrice) and adds what makes a
 * fill realistic: pessimistic intra-bar order, gaps, maker/taker fees, slippage, partial exits,
 * break-even moves and running MAE/MFE.
 *
 * Assumptions (shown in the report, BT-90):
 *  - A bar that touches stop and target is read as stop first, because the path inside the bar
 *    is unknown (no finer sub-bars).
 *  - A bar that opens beyond a stop fills it at the open; a target gapped over fills at the open.
 *  - Limit entries and targets are maker fills without slippage; market entries, stop entries,
 *    stop exits and manual exits are taker fills with `slippageTicks` against the trader.
 *  - A position is first checked on the bar after its entry bar. A stop moved to break-even
 *    counts from the bar after the target that triggered it.
 *  - Fees are basis points of the notional (price x point value x size) per fill.
 */
import { fillPrice, type Candle, type Direction, type OrderType } from "./backtest";

export const DEFAULT_TAKER_FEE_BPS = 4.5;
export const DEFAULT_MAKER_FEE_BPS = 1.5;

/** How exits are matched: the classic round-turn cost model, or this engine's bps model. */
export type FillModel = "classic" | "realistic";
export const isFillModel = (value: unknown): value is FillModel =>
  value === "classic" || value === "realistic";

export interface EngineConfig {
  tick: number;
  pointValue: number;
  takerFeeBps: number;
  makerFeeBps: number;
  slippageTicks: number;
}

export type Liquidity = "maker" | "taker";
export type SimExitReason = "stop" | "target" | "manual";

export interface SimExit {
  price: number;
  qty: number;
  at: number;
  reason: SimExitReason;
  liquidity: Liquidity;
  /** Currency lost to slippage on this fill (already inside `price`). */
  slippageCost?: number;
}

export interface SimTarget {
  price: number;
  qty: number;
  /** a target only counts on bars after this timestamp */
  since: number;
  filled?: boolean;
}

export interface SimPosition {
  id: string;
  dir: Direction;
  entry: number;
  /** R is measured against this stop, even after a move to break-even. */
  initialStop: number;
  stop: number;
  stopSince: number;
  /** Size at entry; what exits already closed is in `exits`. */
  contracts: number;
  entryAt: number;
  targets: SimTarget[];
  breakevenOnFirstTarget: boolean;
  /** Worst and best excursion from entry in points, so far. */
  maePts: number;
  mfePts: number;
  exits: SimExit[];
  entryFee: number;
  entrySlippageCost: number;
  entryLiquidity?: Liquidity;
}

export interface SimOrder {
  id: string;
  dir: Direction;
  type: OrderType;
  price: number;
  contracts: number;
  stop: number;
  targets: SimTarget[];
  breakevenOnFirstTarget: boolean;
}

export interface SettleInput {
  dir: Direction;
  entry: number;
  initialStop: number;
  contracts: number;
  exits: SimExit[];
  entryLiquidity?: Liquidity;
  entrySlippageCost?: number;
}

export interface Settlement {
  grossPnl: number;
  fees: number;
  slippageCost: number;
  netPnl: number;
  /** Price R: gross move over the initial stop distance, like a live trade's R. */
  r: number;
  /** Net P&L over the money risked at the initial stop. */
  netR: number;
  avgExit: number;
}

export interface ClosedSim extends Settlement {
  id: string;
  dir: Direction;
  entry: number;
  initialStop: number;
  contracts: number;
  entryAt: number;
  exitAt: number;
  exitReason: SimExitReason;
  exits: SimExit[];
  maeR: number;
  mfeR: number;
}

const EPS = 1e-9;
const bps = (config: EngineConfig, liquidity: Liquidity) =>
  liquidity === "maker" ? config.makerFeeBps : config.takerFeeBps;
const feeFor = (config: EngineConfig, liquidity: Liquidity, price: number, qty: number) =>
  (bps(config, liquidity) * price * config.pointValue * qty) / 10_000;
const slipPoints = (config: EngineConfig) => config.slippageTicks * config.tick;
const openQty = (p: SimPosition) => p.contracts - p.exits.reduce((sum, e) => sum + e.qty, 0);

/** Gross, fees, slippage and net of a closed trade, and R on the initial stop. */
export function settleTrade(input: SettleInput, config: EngineConfig): Settlement {
  const long = input.dir === "LONG";
  const entryLiquidity = input.entryLiquidity ?? "taker";
  let grossPnl = 0;
  let qty = 0;
  let weighted = 0;
  let fees = feeFor(config, entryLiquidity, input.entry, input.contracts);
  let slippageCost = input.entrySlippageCost ?? 0;
  for (const e of input.exits) {
    grossPnl += (long ? e.price - input.entry : input.entry - e.price) * e.qty * config.pointValue;
    fees += feeFor(config, e.liquidity, e.price, e.qty);
    slippageCost += e.slippageCost ?? 0;
    qty += e.qty;
    weighted += e.price * e.qty;
  }
  const avgExit = qty ? weighted / qty : input.entry;
  const risk = Math.abs(input.entry - input.initialStop);
  const points = long ? avgExit - input.entry : input.entry - avgExit;
  const netPnl = grossPnl - fees;
  const riskMoney = risk * config.pointValue * input.contracts;
  return {
    grossPnl,
    fees,
    slippageCost,
    netPnl,
    r: risk ? points / risk : 0,
    netR: riskMoney ? netPnl / riskMoney : 0,
    avgExit,
  };
}

function finish(p: SimPosition, exits: SimExit[], config: EngineConfig): ClosedSim {
  const risk = Math.abs(p.entry - p.initialStop);
  const last = exits[exits.length - 1]!;
  const stopped = exits.some((e) => e.reason === "stop");
  return {
    id: p.id,
    dir: p.dir,
    entry: p.entry,
    initialStop: p.initialStop,
    contracts: p.contracts,
    entryAt: p.entryAt,
    exitAt: last.at,
    exitReason: stopped ? "stop" : last.reason,
    exits,
    maeR: risk ? p.maePts / risk : 0,
    mfeR: risk ? p.mfePts / risk : 0,
    ...settleTrade(
      {
        dir: p.dir,
        entry: p.entry,
        initialStop: p.initialStop,
        contracts: p.contracts,
        exits,
        entryLiquidity: p.entryLiquidity,
        entrySlippageCost: p.entrySlippageCost,
      },
      config,
    ),
  };
}

/** Price after slippage against the trader: buying pays more, selling gets less. */
export const applySlippage = (price: number, buying: boolean, config: EngineConfig) =>
  buying ? price + slipPoints(config) : price - slipPoints(config);

function openPosition(
  order: SimOrder,
  raw: number,
  bar: Candle,
  config: EngineConfig,
): SimPosition {
  const long = order.dir === "LONG";
  const liquidity: Liquidity = order.type === "limit" ? "maker" : "taker";
  const entry = liquidity === "maker" ? raw : applySlippage(raw, long, config);
  return {
    id: order.id,
    dir: order.dir,
    entry,
    initialStop: order.stop,
    stop: order.stop,
    stopSince: bar.timestamp,
    contracts: order.contracts,
    entryAt: bar.timestamp,
    targets: order.targets.map((t) => ({ ...t, filled: false })),
    breakevenOnFirstTarget: order.breakevenOnFirstTarget,
    maePts: 0,
    mfePts: 0,
    exits: [],
    entryFee: feeFor(config, liquidity, entry, order.contracts),
    entrySlippageCost:
      liquidity === "taker" ? slipPoints(config) * config.pointValue * order.contracts : 0,
    entryLiquidity: liquidity,
  };
}

const takerExit = (
  p: SimPosition,
  raw: number,
  at: number,
  reason: SimExitReason,
  qty: number,
  config: EngineConfig,
): SimExit => ({
  // closing a long sells, closing a short buys
  price: applySlippage(raw, p.dir === "SHORT", config),
  qty,
  at,
  reason,
  liquidity: "taker",
  slippageCost: slipPoints(config) * config.pointValue * qty,
});

function stepPosition(
  p: SimPosition,
  bar: Candle,
  config: EngineConfig,
): { position: SimPosition; closed?: ClosedSim } {
  if (bar.timestamp <= p.entryAt) return { position: p };
  const long = p.dir === "LONG";
  const next: SimPosition = {
    ...p,
    targets: p.targets.map((t) => ({ ...t })),
    exits: [...p.exits],
  };

  const stopHit = bar.timestamp > p.stopSince && (long ? bar.low <= p.stop : bar.high >= p.stop);
  if (stopHit) {
    // the stop wins over any target of the same bar; a gap fills at the open
    const raw = long ? Math.min(p.stop, bar.open) : Math.max(p.stop, bar.open);
    next.maePts = Math.max(next.maePts, long ? p.entry - raw : raw - p.entry);
    const exit = takerExit(next, raw, bar.timestamp, "stop", openQty(next), config);
    next.exits.push(exit);
    return { position: next, closed: finish(next, next.exits, config) };
  }

  let firstFill = false;
  for (const t of next.targets) {
    if (t.filled || t.qty <= 0 || bar.timestamp <= t.since) continue;
    const valid = long ? t.price > p.entry : t.price < p.entry;
    if (!valid || !(long ? bar.high >= t.price : bar.low <= t.price)) continue;
    const price = long ? Math.max(t.price, bar.open) : Math.min(t.price, bar.open);
    t.filled = true;
    firstFill ||= !p.targets.some((x) => x.filled);
    next.exits.push({ price, qty: t.qty, at: bar.timestamp, reason: "target", liquidity: "maker" });
  }
  next.mfePts = Math.max(next.mfePts, long ? bar.high - p.entry : p.entry - bar.low);
  next.maePts = Math.max(next.maePts, long ? p.entry - bar.low : bar.high - p.entry);

  if (openQty(next) <= EPS) return { position: next, closed: finish(next, next.exits, config) };
  if (firstFill && next.breakevenOnFirstTarget && next.stop !== p.entry) {
    next.stop = p.entry;
    next.stopSince = bar.timestamp;
  }
  return { position: next };
}

/**
 * Advances the simulation by one bar: open positions are matched first (stop before targets),
 * then resting orders fill. A position opened on this bar is first checked on the next one.
 * Inputs are not mutated.
 */
export function stepBarSimulation(
  positions: readonly SimPosition[],
  orders: readonly SimOrder[],
  bar: Candle,
  config: EngineConfig,
): { positions: SimPosition[]; orders: SimOrder[]; closed: ClosedSim[] } {
  const open: SimPosition[] = [];
  const closed: ClosedSim[] = [];
  for (const p of positions) {
    const step = stepPosition(p, bar, config);
    if (step.closed) closed.push(step.closed);
    else open.push(step.position);
  }
  const resting: SimOrder[] = [];
  for (const order of orders) {
    const raw = fillPrice(order.dir, order.type, order.price, bar);
    if (raw === null) resting.push(order);
    else open.push(openPosition(order, raw, bar, config));
  }
  return { positions: open, orders: resting, closed };
}

/** Closes what is left of a position at `price` as a taker fill (with slippage). */
export function closeManually(
  p: SimPosition,
  price: number,
  at: number,
  config: EngineConfig,
): ClosedSim {
  const qty = openQty(p);
  const exits = qty > EPS ? [...p.exits, takerExit(p, price, at, "manual", qty, config)] : p.exits;
  return finish(p, exits, config);
}

export interface MetricTrade {
  pnl: number;
  r: number;
  entryAt: number;
  exitAt: number;
}

export interface BacktestMetrics {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  expectancyR: number;
  expectancyMoney: number;
  grossProfit: number;
  grossLoss: number;
  /** null without a losing trade: no Infinity. */
  profitFactor: number | null;
  maxDrawdownMoney: number;
  /** Fraction of the equity peak, 0.1 = 10 %. */
  maxDrawdownPct: number;
  maxDrawdownR: number;
  avgHoldMs: number;
  maxWinStreak: number;
  maxLossStreak: number;
  /** Mean over standard deviation of per-trade returns (not annualised); null if undefined. */
  sharpe: number | null;
  /** Mean over downside deviation (target 0) of per-trade returns; null without losses. */
  sortino: number | null;
}

/**
 * Session metrics over closed trades. Per-trade return = P&L over the balance before the trade.
 * Sharpe uses the sample deviation (n-1); Sortino the downside deviation over all n trades.
 */
export function computeBacktestMetrics(
  input: readonly MetricTrade[],
  initialBalance: number,
): BacktestMetrics {
  const trades = [...input].sort((a, b) => a.exitAt - b.exitAt);
  let balance = initialBalance;
  let peak = initialBalance;
  let cumR = 0;
  let peakR = 0;
  let maxDrawdownMoney = 0;
  let maxDrawdownPct = 0;
  let maxDrawdownR = 0;
  let winStreak = 0;
  let lossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let totalR = 0;
  let hold = 0;
  const returns: number[] = [];
  for (const t of trades) {
    returns.push(balance > 0 ? t.pnl / balance : 0);
    balance += t.pnl;
    peak = Math.max(peak, balance);
    maxDrawdownMoney = Math.max(maxDrawdownMoney, peak - balance);
    if (peak > 0) maxDrawdownPct = Math.max(maxDrawdownPct, (peak - balance) / peak);
    cumR += t.r;
    peakR = Math.max(peakR, cumR);
    maxDrawdownR = Math.max(maxDrawdownR, peakR - cumR);
    totalR += t.r;
    hold += Math.max(0, t.exitAt - t.entryAt);
    if (t.pnl > 0) {
      wins++;
      grossProfit += t.pnl;
      winStreak++;
      lossStreak = 0;
    } else if (t.pnl < 0) {
      losses++;
      grossLoss -= t.pnl;
      lossStreak++;
      winStreak = 0;
    } else {
      winStreak = 0;
      lossStreak = 0;
    }
    maxWinStreak = Math.max(maxWinStreak, winStreak);
    maxLossStreak = Math.max(maxLossStreak, lossStreak);
  }
  const n = trades.length;
  const mean = n ? returns.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const downside = n ? Math.sqrt(returns.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / n) : 0;
  return {
    trades: n,
    wins,
    losses,
    winRate: n ? wins / n : 0,
    expectancyR: n ? totalR / n : 0,
    expectancyMoney: n ? (balance - initialBalance) / n : 0,
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    maxDrawdownMoney,
    maxDrawdownPct,
    maxDrawdownR,
    avgHoldMs: n ? hold / n : 0,
    maxWinStreak,
    maxLossStreak,
    sharpe: sd > 1e-12 ? mean / sd : null,
    sortino: downside > 1e-12 ? mean / downside : null,
  };
}

/** The execution assumptions of a session as report lines (BT-90). */
export function executionAssumptions(
  model: FillModel,
  config: Pick<EngineConfig, "takerFeeBps" | "makerFeeBps" | "slippageTicks">,
): string[] {
  const common = [
    "Berühren Stop und Ziel dieselbe Kerze, zählt der Stop zuerst (Pfad innerhalb der Kerze unbekannt).",
    "Öffnet eine Kerze jenseits eines Stops, füllt er zum Eröffnungskurs, nicht zum Stop-Preis.",
    "Eine Position wird erst ab der Kerze nach dem Einstieg geprüft; ein auf Break-even gezogener Stop gilt erst ab der Folgekerze.",
  ];
  if (model === "classic")
    return [
      ...common,
      "Kosten: Round-Turn-Gebühr plus Spread je Kontrakt laut Kontraktdaten, keine Slippage.",
    ];
  return [
    ...common,
    `Gebühren: ${config.takerFeeBps} bps Taker (Markt-/Stop-Einstieg, Stop- und manuelle Exits), ${config.makerFeeBps} bps Maker (Limit-Einstieg, Take-Profits), vom Nominalwert je Füllung.`,
    `Slippage: ${config.slippageTicks} Tick(s) gegen dich bei Taker-Füllungen; Limit-Füllungen ohne Slippage.`,
  ];
}
