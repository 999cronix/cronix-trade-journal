/**
 * Fixed asset cards for the plan outlook, per horizon. A plan's free-text symbol maps onto
 * one card; anything unknown falls under "Other" so the plan stays visible.
 */
export type Horizon = "daily" | "weekly";

export interface OutlookAsset {
  key: string;
  label: string;
  aliases: string[];
}

export const OTHER_KEY = "OTHER";

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9.]/g, "");
const QUOTE_SUFFIXES = ["USD", "USDT", "USDC", "PERP"];

const WEEKLY_ONLY: OutlookAsset[] = [
  { key: "USDT.D", label: "USDT.D", aliases: ["USDTD", "USDTDOMINANCE"] },
  { key: "TOTAL", label: "TOTAL", aliases: ["CRYPTOCAP:TOTAL"] },
  { key: "OTHERS", label: "OTHERS", aliases: ["CRYPTOCAP:OTHERS"] },
  { key: "DXY", label: "DXY", aliases: ["USDX"] },
];

const DAILY: OutlookAsset[] = [
  { key: "BTC", label: "BTC", aliases: ["XBT"] },
  { key: "ETH", label: "ETH", aliases: [] },
  {
    key: "NQ",
    label: "NQ",
    aliases: ["NQ1", "MNQ", "MNQ1", "USTEC", "NAS100", "US100"],
  },
  {
    key: "SP500",
    label: "S&P 500",
    aliases: ["SPX", "SPX500", "ES", "ES1", "MES", "MES1", "US500"],
  },
  { key: "XAU", label: "XAU", aliases: ["XAUUSD", "GOLD"] },
  { key: "SOL", label: "SOL", aliases: [] },
  { key: "HYPE", label: "HYPE", aliases: [] },
  { key: "TAO", label: "TAO", aliases: [] },
  { key: "SUI", label: "SUI", aliases: [] },
  { key: "ZEC", label: "ZEC", aliases: [] },
  { key: "ONDO", label: "ONDO", aliases: [] },
  { key: "DOGE", label: "DOGE", aliases: [] },
  { key: "XRP", label: "XRP", aliases: [] },
  { key: "NEAR", label: "NEAR", aliases: [] },
];

const ALL_ASSETS = [...WEEKLY_ONLY, ...DAILY];

/** The fixed list for the horizon, then the trader's own assets (`extra`) at the end. */
export function assetsFor(horizon: Horizon, extra: OutlookAsset[] = []): OutlookAsset[] {
  return [...(horizon === "weekly" ? ALL_ASSETS : DAILY), ...extra];
}

/**
 * A trader-added asset from a name and optional comma-separated aliases. Null when the name is
 * empty or already taken by a built-in or earlier asset.
 */
export function customAsset(
  label: string,
  aliases: string,
  existing: OutlookAsset[] = [],
): OutlookAsset | null {
  const name = label.trim().slice(0, 24);
  const key = norm(name);
  if (!key) return null;
  if ([...ALL_ASSETS, ...existing].some((a) => a.key === key)) return null;
  return {
    key,
    label: name,
    aliases: aliases
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 10),
  };
}

/** Asset key for a plan symbol such as "BTCUSDT", "MNQ1!" or "CRYPTOCAP:TOTAL". */
export function assetFor(symbol: string, extra: OutlookAsset[] = []): string {
  const s = norm(symbol);
  if (!s) return OTHER_KEY;
  for (const asset of [...ALL_ASSETS, ...extra]) {
    const names = [asset.key, ...asset.aliases].map(norm);
    if (names.some((n) => s === n || QUOTE_SUFFIXES.some((q) => s === n + q))) return asset.key;
  }
  return OTHER_KEY;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local `YYYY-MM-DD` for daily, ISO-8601 week (`YYYY-Www`, Thursday rule) for weekly. */
export function periodKey(horizon: Horizon, date: Date): string {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  if (horizon === "daily") return `${y}-${pad(m + 1)}-${pad(d)}`;
  const t = new Date(Date.UTC(y, m, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${pad(week)}`;
}

const DAY_MS = 86_400_000;

/** A local date inside the period: the day itself, or the Thursday of the ISO week. */
export function periodDate(horizon: Horizon, period: string): Date {
  if (horizon === "daily") {
    const [y, m, d] = period.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d, 12);
  }
  const [y, w] = period.split("-W").map(Number) as [number, number];
  // the week containing 4 January is week 1; step to its Thursday, then by whole weeks
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const week1Thursday = jan4.getTime() + (4 - (jan4.getUTCDay() || 7)) * DAY_MS;
  const t = new Date(week1Thursday + (w - 1) * 7 * DAY_MS);
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 12);
}

/** The period `steps` days (daily) or weeks (weekly) away. */
export function shiftPeriod(horizon: Horizon, period: string, steps: number): string {
  const d = periodDate(horizon, period);
  d.setDate(d.getDate() + steps * (horizon === "weekly" ? 7 : 1));
  return periodKey(horizon, d);
}
