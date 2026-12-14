/**
 * Prop-firm challenge rules applied to a backtest, and a Monte Carlo of the same trades:
 * would this edge pass the challenge, and how often would it blow the drawdown first?
 */
export interface Challenge {
  /** profit to reach, in $ above the start balance */
  target: number;
  /** allowed loss from the start (static) or from the highest balance (trailing), in $ */
  maxDrawdown: number;
  trailing: boolean;
  /** worst allowed loss in one day, in $; null = no daily rule */
  dailyLoss: number | null;
}

export interface ChallengeTrade {
  pnl: number;
  /** calendar day the trade closed, "YYYY-MM-DD" */
  day: string;
}

export type ChallengeState = {
  status: "passed" | "failed" | "running";
  reason: string;
  /** trades it took to pass or fail */
  after: number | null;
  balance: number;
  /** closest the account came to the drawdown floor, as a share of the allowance */
  drawdownUsed: number;
  worstDay: number;
};

export function runChallenge(
  trades: ChallengeTrade[],
  start: number,
  c: Challenge,
): ChallengeState {
  let balance = start;
  let peak = start;
  let used = 0;
  let worstDay = 0;
  const dayPnl = new Map<string, number>();
  for (let i = 0; i < trades.length; i++) {
    const t = trades[i]!;
    balance += t.pnl;
    peak = Math.max(peak, balance);
    const floor = (c.trailing ? peak : start) - c.maxDrawdown;
    used = Math.max(used, ((c.trailing ? peak : start) - balance) / c.maxDrawdown);
    const day = (dayPnl.get(t.day) ?? 0) + t.pnl;
    dayPnl.set(t.day, day);
    worstDay = Math.min(worstDay, day);
    const done = (status: "passed" | "failed", reason: string): ChallengeState => ({
      status,
      reason,
      after: i + 1,
      balance,
      drawdownUsed: Math.max(0, used),
      worstDay,
    });
    if (balance <= floor) return done("failed", "Max. Drawdown erreicht");
    if (c.dailyLoss && day <= -c.dailyLoss)
      return done("failed", `Tagesverlust-Limit am ${t.day} erreicht`);
    if (balance - start >= c.target) return done("passed", "Gewinnziel erreicht");
  }
  return {
    status: "running",
    reason: `noch ${Math.max(0, c.target - (balance - start)).toFixed(0)} $ bis zum Ziel`,
    after: null,
    balance,
    drawdownUsed: Math.max(0, used),
    worstDay,
  };
}

/** Small deterministic PRNG so a simulation gives the same numbers every time. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quantile = (sorted: number[], q: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! : 0;

/**
 * Resample the trades' P&L with replacement: `runs` sequences of `horizon` trades each.
 * With a challenge, each run stops when it passes or fails (daily rules need real days,
 * so the simulation applies target and drawdown only).
 */
export function monteCarlo(
  pnls: number[],
  opts: { start: number; horizon: number; runs?: number; seed?: number; challenge?: Challenge },
) {
  const runs = opts.runs ?? 2000;
  const rand = mulberry32(opts.seed ?? 42);
  const ends: number[] = [];
  const drawdowns: number[] = [];
  let passed = 0;
  let failed = 0;
  for (let r = 0; r < runs && pnls.length; r++) {
    let balance = opts.start;
    let peak = balance;
    let dd = 0;
    for (let i = 0; i < opts.horizon; i++) {
      balance += pnls[Math.floor(rand() * pnls.length)]!;
      peak = Math.max(peak, balance);
      dd = Math.max(dd, peak - balance);
      const c = opts.challenge;
      if (c) {
        if (balance <= (c.trailing ? peak : opts.start) - c.maxDrawdown) {
          failed++;
          break;
        }
        if (balance - opts.start >= c.target) {
          passed++;
          break;
        }
      }
    }
    ends.push(balance - opts.start);
    drawdowns.push(dd);
  }
  ends.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const n = ends.length || 1;
  return {
    runs: ends.length,
    p5: quantile(ends, 0.05),
    p50: quantile(ends, 0.5),
    p95: quantile(ends, 0.95),
    lossProb: ends.filter((e) => e < 0).length / n,
    ddP50: quantile(drawdowns, 0.5),
    ddP95: quantile(drawdowns, 0.95),
    passProb: opts.challenge ? passed / n : null,
    failProb: opts.challenge ? failed / n : null,
  };
}
