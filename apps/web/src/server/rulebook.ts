import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { accounts, db, propAccounts, tradePlans, trades } from "@/db";
import { dayKeyOf } from "@cronix/journal-core";
import {
  applyCapChange,
  bigWeekState,
  brokeAfterLosses,
  contingencyRule,
  defaultRulebook,
  drawdownState,
  followedStreak,
  groupOf,
  lowWrState,
  riskCheck,
  sanitizeRulebook,
  sizeWindow,
  tradeRiskUsd,
  type OpenPosition,
  type Rulebook,
  type RulebookStatus,
} from "@/lib/rulebook";
import { parseLimits } from "@/lib/circuit-breaker";
import { weekStartOf } from "@/lib/news-weeks";
import { planMetrics, pointValue } from "@/lib/trade-plan";
import { safeJsonParse } from "@/lib/safe-json";
import { requireValue } from "./api";
import { text } from "./validation";
import { nowIso } from "./ids";
import { getMultipliers, getSetting, getTimeZone, setSetting } from "./settings";
import { storedWeeks } from "./news-weeks";

/**
 * The `rulebook` setting. Until it is saved once, the first read builds it from the old circuit
 * breaker limits plus the defaults.
 */
export function getRulebook(): Rulebook {
  const legacy = parseLimits(safeJsonParse<unknown>(getSetting("circuitBreaker"), null));
  const base = defaultRulebook(legacy);
  const raw = safeJsonParse<unknown>(getSetting("rulebook"), null);
  return raw ? sanitizeRulebook(raw, base).value : base;
}

export const saveRulebook = (rb: Rulebook) => setSetting("rulebook", JSON.stringify(rb));

/**
 * Applies a partial update. The cap history is kept by the server: raising `maxRiskPct` needs a
 * `capReason`, any change is logged.
 */
export function patchRulebook(body: Record<string, unknown>): Rulebook {
  const { capReason, riskCapHistory: _history, ...rest } = body;
  void _history;
  const current = getRulebook();
  const { value, errors } = sanitizeRulebook(rest, current);
  requireValue(errors.length === 0, errors.join(" "));
  let next = value;
  if (value.maxRiskPct !== current.maxRiskPct) {
    const reason = typeof capReason === "string" ? capReason.trim() : "";
    requireValue(
      value.maxRiskPct <= current.maxRiskPct || (text(capReason, 500) && reason),
      "Give a reason for raising the risk cap.",
    );
    next = applyCapChange(
      { ...value, maxRiskPct: current.maxRiskPct },
      value.maxRiskPct,
      reason,
      nowIso().slice(0, 10),
    );
  }
  saveRulebook(next);
  return next;
}

/** ISO start of the journal day `day` in `timeZone` (15-minute resolution). */
function dayStartIso(day: string, timeZone: string): string {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  for (let ms = midnight - 14 * 3_600_000; ms <= midnight + 12 * 3_600_000; ms += 900_000) {
    const iso = new Date(ms).toISOString();
    if (dayKeyOf(iso, timeZone) === day) return iso;
  }
  return new Date(midnight).toISOString();
}

const EVENT_DAY = /\bCPI\b|FOMC|Federal Funds|Fed Chair|non-?farm/i;

/** Stored news weeks only, no network: is a CPI, FOMC or NFP release on this journal day? */
function isEventDay(day: string, timeZone: string): boolean {
  const week = storedWeeks().get(weekStartOf(day));
  return Boolean(
    week?.events.some((e) => dayKeyOf(e.at, timeZone) === day && EVENT_DAY.test(e.title)),
  );
}

type TradeRow = typeof trades.$inferSelect;

/** $ per price point: Settings multiplier, CME index futures, else 1 for crypto and shares. */
function perPointFor(rb: Rulebook, symbol: string, assetClass: string | null) {
  const known = pointValue(symbol, getMultipliers());
  if (known !== null) return known;
  if (groupOf(rb, symbol)?.id === "crypto" || assetClass === "crypto" || assetClass === "equity")
    return 1;
  return null;
}

/**
 * Accounts a figure is about. A chosen account always counts; "all" skips demo, archived and
 * prop-firm accounts (the prop tracker has its own rules).
 */
function scopeAccounts(accountId: string | null) {
  const all = db.select().from(accounts).all();
  if (accountId) return all.filter((a) => a.id === accountId);
  const prop = new Set(
    db
      .select({ id: propAccounts.journalAccountId })
      .from(propAccounts)
      .where(isNotNull(propAccounts.journalAccountId))
      .all()
      .map((r) => r.id),
  );
  return all.filter((a) => !a.archivedAt && a.broker !== "demo" && !prop.has(a.id));
}

const isProp = (accountId: string) =>
  Boolean(
    db
      .select({ id: propAccounts.id })
      .from(propAccounts)
      .where(eq(propAccounts.journalAccountId, accountId))
      .get(),
  );

function equityOf(scope: { initialBalance: number }[], rows: TradeRow[]) {
  const initial = scope.reduce((s, a) => s + a.initialBalance, 0);
  const closed = rows
    .filter((t) => t.status !== "open" && t.closedAt)
    .sort((a, b) => a.closedAt!.localeCompare(b.closedAt!));
  let equity = initial;
  let peak = initial;
  for (const t of closed) {
    equity += t.netPnl;
    peak = Math.max(peak, equity);
  }
  return { initial, equity, peak };
}

/** The trade that closed last, whatever its result. */
function lastClosedOf(rows: TradeRow[]) {
  const last = rows
    .filter((t) => t.status !== "open" && t.closedAt)
    .sort((a, b) => b.closedAt!.localeCompare(a.closedAt!))[0];
  return last ? { key: last.key, status: last.status, closedAt: last.closedAt } : null;
}

export function rulebookStatus(accountId: string | null): RulebookStatus {
  const rb = getRulebook();
  const timeZone = getTimeZone();
  const scope = scopeAccounts(accountId);
  const ids = scope.map((a) => a.id);
  const rows = ids.length
    ? db.select().from(trades).where(inArray(trades.accountId, ids)).all()
    : [];
  const { initial, equity, peak } = equityOf(scope, rows);
  const haveBalance = initial > 0;
  const riskOf = (t: TradeRow) =>
    tradeRiskUsd(
      { avgEntry: t.avgEntry, stopLoss: t.stopLoss, quantity: t.openQuantity || t.quantity },
      perPointFor(rb, t.symbol, t.assetClass),
    );
  const fullRiskOf = (t: TradeRow) =>
    tradeRiskUsd(
      { avgEntry: t.avgEntry, stopLoss: t.stopLoss, quantity: t.quantity },
      perPointFor(rb, t.symbol, t.assetClass),
    );

  const today = dayKeyOf(nowIso(), timeZone);
  const dayStart = dayStartIso(today, timeZone);
  const recent = [...rows]
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .slice(0, 40)
    .map((t) => ({
      status: t.status,
      netPnl: t.netPnl,
      openedAt: t.openedAt,
      closedAt: t.closedAt,
      riskUsd: fullRiskOf(t),
    }));

  // WB-02 figures: documented trades since the start date
  const since = rb.raiseGate.sinceDate;
  const sinceTrades = rows.filter((t) => !since || t.openedAt.slice(0, 10) >= since);
  const closedSince = sinceTrades.filter((t) => t.status !== "open");
  const first = sinceTrades.map((t) => t.openedAt).sort()[0];
  const months = first
    ? Math.floor((Date.parse(nowIso()) - Date.parse(first)) / (30.4375 * 86_400_000))
    : 0;
  const judged = closedSince.filter((t) => t.followedPlan !== null);
  const byClose = [...closedSince].sort((a, b) =>
    (a.closedAt ?? "").localeCompare(b.closedAt ?? ""),
  );

  // this week in R, by day (Monday in the journal timezone)
  const weekStart = weekStartOf(today);
  const weekRows = rows.filter(
    (t) => t.closedAt && t.status !== "open" && dayKeyOf(t.closedAt, timeZone) >= weekStart,
  );
  const byDay = new Map<string, number>();
  for (const t of weekRows) {
    const risk = fullRiskOf(t);
    if (!risk) continue;
    const day = dayKeyOf(t.closedAt!, timeZone);
    byDay.set(day, (byDay.get(day) ?? 0) + t.netPnl / risk);
  }
  const weekPnl = weekRows.reduce((s, t) => s + t.netPnl, 0);
  const weekGainPct =
    haveBalance && equity - weekPnl > 0 ? (weekPnl / (equity - weekPnl)) * 100 : null;

  const readyPlans = db
    .select()
    .from(tradePlans)
    .where(and(eq(tradePlans.status, "planned"), isNotNull(tradePlans.readyAt)))
    .all()
    .map((p) => ({
      id: p.id,
      symbol: p.symbol,
      direction: p.direction,
      riskUsd: planMetrics(
        {
          direction: p.direction,
          entry: p.entry,
          stop: p.stop,
          target: p.target,
          size: p.size,
          riskAmount: p.riskAmount,
        },
        perPointFor(rb, p.symbol, null),
      ).riskUsd,
    }));

  const propScope = accountId ? isProp(accountId) : false;
  return {
    equity: haveBalance ? equity : null,
    initialBalance: haveBalance ? initial : null,
    drawdown:
      haveBalance && !propScope
        ? drawdownState(rb, peak, equity)
        : { level: "none", ddPct: 0, ratio: 0, message: "" },
    raise: {
      months,
      netPnl: closedSince.reduce((s, t) => s + t.netPnl, 0),
      documented: closedSince.filter((t) => t.reviewedAt && t.emotion && t.followedPlan !== null)
        .length,
      equity: haveBalance ? equity : null,
      initialBalance: haveBalance ? initial : null,
      followedShare: judged.length
        ? judged.filter((t) => t.followedPlan).length / judged.length
        : null,
      tradesSince: closedSince.length,
      // WB-43 a: threshold ladder facts (oldest first)
      streak: followedStreak(byClose.map((t) => t.followedPlan)),
      afterLosses: brokeAfterLosses(
        byClose.map((t) => ({ netPnl: t.netPnl, followedPlan: t.followedPlan })),
      ),
      brokenWeek: weekRows.filter((t) => t.followedPlan === false).length,
    },
    positions: rows
      .filter((t) => t.status === "open")
      .map((t): OpenPosition => ({ symbol: t.symbol, direction: t.direction, riskUsd: riskOf(t) })),
    readyPlans,
    lastClosed: lastClosedOf(rows),
    window: sizeWindow(rb, recent, dayStart),
    bigWeek: bigWeekState(
      rb,
      [...byDay].map(([day, r]) => ({ day, r })),
      today,
    ),
    lowWr: lowWrState(rb, rows),
    rules: {
      weekGain: contingencyRule(rb, "weekGain"),
      streakLoss: contingencyRule(rb, "streakLoss"),
      correlated: contingencyRule(rb, "correlated"),
    },
    weekGainActive:
      rb.weekGainTriggerPct !== null &&
      weekGainPct !== null &&
      weekGainPct >= rb.weekGainTriggerPct,
    eventDay: isEventDay(today, timeZone),
  };
}

/** The cap check of one plan, as the Execute button applies it. */
export function planRiskCheck(plan: typeof tradePlans.$inferSelect) {
  const rb = getRulebook();
  const { riskUsd } = planMetrics(
    {
      direction: plan.direction,
      entry: plan.entry,
      stop: plan.stop,
      target: plan.target,
      size: plan.size,
      riskAmount: plan.riskAmount,
    },
    perPointFor(rb, plan.symbol, null),
  );
  const scope = scopeAccounts(plan.accountId);
  const ids = scope.map((a) => a.id);
  const rows = ids.length
    ? db.select().from(trades).where(inArray(trades.accountId, ids)).all()
    : [];
  const { initial, equity } = equityOf(scope, rows);
  const riskPct = riskUsd !== null && initial > 0 && equity > 0 ? (riskUsd / equity) * 100 : null;
  const timeZone = getTimeZone();
  return riskCheck(rb, {
    riskPct,
    override: plan.riskOverride,
    eventDay: isEventDay(dayKeyOf(nowIso(), timeZone), timeZone),
  });
}
