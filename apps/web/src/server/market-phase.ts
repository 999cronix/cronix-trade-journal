import { closeSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@/db";
import { instrumentClass } from "@/lib/kb";
import { marketPhase, toDaily, type DailyBar, type MarketPhase } from "@/lib/market-phase";
import { nyOffset } from "@/lib/trainer-sessions";
import { externalMarketFetchDisabled } from "./settings";
import { REPLAY_FILES, type ReplaySymbol } from "./replay-data";

/**
 * Daily candles for the market phase: index futures and gold from the local 1-minute files,
 * crypto from Binance's free public daily candles. Both are cached in memory.
 */

/** The local data file a journal symbol can be read from. */
export function replaySymbolFor(symbol: string): ReplaySymbol | null {
  const s = symbol.toUpperCase();
  if (/XAU|GOLD|^M?GC/.test(s)) return "XAUUSD";
  if (/^(M?NQ|US100|USTEC|NAS100)/.test(s)) return "US100";
  if (/^(M?ES|US500|SPX)/.test(s)) return "US500";
  return null;
}

const local = new Map<ReplaySymbol, { mtime: number; days: DailyBar[] }>();

/** The whole 1-minute file folded into session days, read in chunks. */
function localDaily(symbol: ReplaySymbol): DailyBar[] {
  const path = join(dataDir(), "replay", REPLAY_FILES[symbol]);
  let mtime: number;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return [];
  }
  const hit = local.get(symbol);
  if (hit?.mtime === mtime) return hit.days;
  const fd = openSync(path, "r");
  const days: DailyBar[] = [];
  try {
    const chunk = Buffer.alloc(1 << 22);
    let carry = "";
    let position = 0;
    for (;;) {
      const read = readSync(fd, chunk, 0, chunk.length, position);
      if (read === 0) break;
      position += read;
      const lines = (carry + chunk.toString("utf8", 0, read)).split("\n");
      carry = lines.pop() ?? "";
      const bars = [];
      for (const line of lines) {
        const p = line.split(",");
        const time = Number(p[0]);
        if (!Number.isFinite(time)) continue;
        bars.push({ time, open: +p[1]!, high: +p[2]!, low: +p[3]!, close: +p[4]! });
      }
      for (const d of toDaily(bars, nyOffset)) {
        const last = days[days.length - 1];
        if (last?.day === d.day) {
          last.high = Math.max(last.high, d.high);
          last.low = Math.min(last.low, d.low);
          last.close = d.close;
        } else days.push(d);
      }
    }
  } finally {
    closeSync(fd);
  }
  local.set(symbol, { mtime, days });
  return days;
}

const crypto = new Map<string, { fetchedDay: number; days: DailyBar[] }>();
const DAY = 86_400_000;

/** Binance spot daily candles (UTC days), about the last 400 days; empty when not listed. */
async function binanceDaily(symbol: string): Promise<DailyBar[]> {
  const today = Math.floor(Date.now() / DAY);
  const hit = crypto.get(symbol);
  if (hit?.fetchedDay === today) return hit.days;
  // Opt-out: the traded symbol never leaves this machine.
  if (externalMarketFetchDisabled()) return [];
  let days: DailyBar[] = [];
  try {
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&limit=1000`,
      { signal: AbortSignal.timeout(8000), redirect: "error" },
    );
    if (res.ok)
      days = ((await res.json()) as unknown[][]).map((k) => ({
        day: Math.floor(Number(k[0]) / DAY),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
      }));
  } catch {
    /* offline or not listed: no phase */
  }
  crypto.set(symbol, { fetchedDay: today, days });
  return days;
}

/** The phase a trade opened in, or null when there is no data for its market. */
export async function phaseFor(symbol: string, openedAt: string): Promise<MarketPhase | null> {
  const t = Date.parse(openedAt);
  const replay = replaySymbolFor(symbol);
  if (replay) {
    const day = Math.floor((t + nyOffset(t) + 6 * 3_600_000) / DAY);
    return marketPhase(localDaily(replay), day);
  }
  if (instrumentClass([symbol]) === "crypto") {
    const pair = symbol
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .replace(/PERP$/, "");
    return marketPhase(await binanceDaily(pair), Math.floor(t / DAY));
  }
  return null;
}

/** "Trend up, High vol, Sep, Fri" */
export const phaseText = (p: MarketPhase | null) =>
  p ? `${p.trend}, ${p.volatility}, ${p.month}, ${p.weekday}` : "unknown (no market data)";
