import { clockTime, dayKeyOf } from "@cronix/journal-core";
import { parseTimestamp } from "@cronix/journal-importers";

/** Deterministic owner suggestion for a screenshot (rules S-1..S-3). Pure; nothing is stored here. */
export interface MatchTrade {
  key: string;
  symbol: string;
  direction: "long" | "short";
  openedAt: string;
  closedAt: string | null;
}
export interface MatchPlan {
  id: string;
  symbol: string;
  title: string;
  plannedAt: string;
}
export interface MatchOutlook {
  id: string;
  asset: string;
  period: string;
}
export interface MatchCandidates {
  trades: MatchTrade[];
  plans: MatchPlan[];
  outlooks: MatchOutlook[];
}
export interface MatchMeta {
  filename: string;
  lastModified?: number;
  /** IANA zone the file name's wall-clock time is read in (the journal's time zone). */
  timeZone: string;
  activePageContext?: { tradeId?: string; planId?: string; date?: string };
}
export type MatchOwnerType = "trade" | "plan" | "day" | "outlook";
export interface MatchTarget {
  ownerType: MatchOwnerType;
  ownerId: string;
  label: string;
  reason:
    "page" | "time-window" | "symbol-day" | "plan-symbol" | "outlook-symbol" | "nearest" | "day";
}
export interface MatchSuggestion {
  primary: MatchTarget;
  /** Other places the user can pick; the day is always among them unless it is the primary. */
  alternatives: MatchTarget[];
}

export const WINDOW_MS = 15 * 60_000;

/** `BTCUSDT_2026-07-02_14-32-10.png`, `CME_MINI_NQ1!_2026-07-02_14-32.png` (TradingView, MetaTrader). */
export function parseScreenshotName(
  filename: string,
): { symbol: string; date: string; time: string | null } | null {
  const m = filename.match(
    /^(.+?)_(\d{4}-\d{2}-\d{2})(?:[_T ](\d{2})[-.:](\d{2}))?(?:[-.:_ ]\d{2})?(?:\.[A-Za-z0-9]+)?$/,
  );
  if (!m) return null;
  const token = m[1]!.split("_").pop()!.split(":").pop()!;
  const symbol = token.replace(/\d!$/, "").toUpperCase();
  if (!/^[A-Z0-9.-]{1,30}$/.test(symbol)) return null;
  return { symbol, date: m[2]!, time: m[3] ? `${m[3]}:${m[4]}` : null };
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Same instrument, allowing a futures month suffix on one side (NQ matches NQZ6 and NQ 03-26). */
export function symbolsMatch(a: string, b: string): boolean {
  const [x, y] = [norm(a), norm(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return (
    short.length >= 2 &&
    long.startsWith(short) &&
    /^([FGHJKMNQUVXZ]\d{1,2}|\d{2,6})$/.test(long.slice(short.length))
  );
}

const tradeLabel = (t: MatchTrade, timeZone: string) =>
  `${t.symbol} ${t.direction === "long" ? "Long" : "Short"} ${clockTime(t.openedAt, timeZone)}`;
const tradeTarget = (
  t: MatchTrade,
  timeZone: string,
  reason: MatchTarget["reason"],
): MatchTarget => ({
  ownerType: "trade",
  ownerId: t.key,
  label: tradeLabel(t, timeZone),
  reason,
});
const dayTarget = (date: string, reason: MatchTarget["reason"] = "day"): MatchTarget => ({
  ownerType: "day",
  ownerId: date,
  label: `Day ${date}`,
  reason,
});

/** 0 inside the trade, otherwise the gap to it. An open trade has no end. */
function distance(t: MatchTrade, at: number): number {
  const start = Date.parse(t.openedAt);
  const end = t.closedAt ? Date.parse(t.closedAt) : Infinity;
  return at < start ? start - at : at > end ? at - end : 0;
}

export function matchScreenshotToTarget(meta: MatchMeta, c: MatchCandidates): MatchSuggestion {
  const { timeZone } = meta;
  const page = meta.activePageContext;
  const parsed = parseScreenshotName(meta.filename);

  const instantMs = (() => {
    if (parsed?.time) {
      const iso = parseTimestamp(`${parsed.date} ${parsed.time}`, timeZone);
      if (iso) return Date.parse(iso);
    }
    return meta.lastModified ?? null;
  })();
  const date = parsed?.date ?? dayKeyOf(new Date(instantMs ?? Date.now()).toISOString(), timeZone);
  const day = dayTarget(date);

  // Rule 1: the open page owns the screenshot.
  if (page?.tradeId) {
    const t = c.trades.find((x) => x.key === page.tradeId);
    return {
      primary: {
        ownerType: "trade",
        ownerId: page.tradeId,
        label: t ? tradeLabel(t, timeZone) : "This trade",
        reason: "page",
      },
      alternatives: [day],
    };
  }
  if (page?.planId) {
    const p = c.plans.find((x) => x.id === page.planId);
    return {
      primary: {
        ownerType: "plan",
        ownerId: page.planId,
        label: p ? `Plan ${p.title || p.symbol}` : "This plan",
        reason: "page",
      },
      alternatives: [day],
    };
  }
  if (page?.date) return { primary: dayTarget(page.date, "page"), alternatives: [] };

  const dayTrades = c.trades.filter((t) => dayKeyOf(t.openedAt, timeZone) === date);
  const byDistance = (list: MatchTrade[]) =>
    instantMs === null
      ? [...list]
      : [...list].sort((a, b) => distance(a, instantMs) - distance(b, instantMs));
  const nearest = (exclude: string[]) =>
    byDistance(dayTrades)
      .filter((t) => !exclude.includes(t.key))
      .slice(0, 3)
      .map((t) => tradeTarget(t, timeZone, "nearest"));
  const result = (primary: MatchTarget): MatchSuggestion => ({
    primary,
    alternatives: [
      ...nearest(primary.ownerType === "trade" ? [primary.ownerId] : []).slice(0, 2),
      day,
    ],
  });

  // Rule 2: the file name names a symbol.
  if (parsed) {
    const sameSymbol = c.trades.filter((t) => symbolsMatch(t.symbol, parsed.symbol));
    if (instantMs !== null) {
      const hit = sameSymbol
        .filter(
          (t) =>
            instantMs >= Date.parse(t.openedAt) - WINDOW_MS &&
            instantMs <= (t.closedAt ? Date.parse(t.closedAt) + WINDOW_MS : Infinity),
        )
        .sort((a, b) => distance(a, instantMs) - distance(b, instantMs))[0];
      if (hit) return result(tradeTarget(hit, timeZone, "time-window"));
    } else {
      const hit = sameSymbol.find((t) => dayKeyOf(t.openedAt, timeZone) === date);
      if (hit) return result(tradeTarget(hit, timeZone, "symbol-day"));
    }
    // W-39: no trade, so the plan of that symbol and day, then the asset outlook.
    const plan = c.plans.find(
      (p) => symbolsMatch(p.symbol, parsed.symbol) && dayKeyOf(p.plannedAt, timeZone) === date,
    );
    if (plan)
      return result({
        ownerType: "plan",
        ownerId: plan.id,
        label: `Plan ${plan.title || plan.symbol}`,
        reason: "plan-symbol",
      });
    const outlook =
      c.outlooks.find((o) => symbolsMatch(o.asset, parsed.symbol) && o.period === date) ??
      c.outlooks.find((o) => symbolsMatch(o.asset, parsed.symbol));
    if (outlook)
      return result({
        ownerType: "outlook",
        ownerId: outlook.id,
        label: `${outlook.asset} outlook`,
        reason: "outlook-symbol",
      });
  }

  // Rules 3/4: the trade of the day nearest in time, otherwise the day itself.
  const [first, ...rest] = nearest([]);
  if (!first) return { primary: day, alternatives: [] };
  return { primary: first, alternatives: [...rest, day] };
}
