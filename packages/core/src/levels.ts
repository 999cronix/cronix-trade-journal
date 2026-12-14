/** A candle; `time` is the open time in epoch milliseconds (UTC). */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type LevelPeriod = "day" | "week" | "month" | "quarter" | "year";

export interface HighLow {
  high: number;
  low: number;
}

const PERIODS: readonly LevelPeriod[] = ["day", "week", "month", "quarter", "year"];

/** UTC start of the day/week (Monday)/month/quarter/year containing `time`. */
export const periodStart = (period: LevelPeriod, time: number): number => {
  const d = new Date(time);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (period) {
    case "day":
      return Date.UTC(y, m, d.getUTCDate());
    case "week":
      return Date.UTC(y, m, d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    case "month":
      return Date.UTC(y, m, 1);
    case "quarter":
      return Date.UTC(y, m - (m % 3), 1);
    case "year":
      return Date.UTC(y, 0, 1);
  }
};

/** High and low of candles opened in [from, to), or null when there are none. */
const highLow = (candles: readonly Candle[], from: number, to: number): HighLow | null => {
  let result: HighLow | null = null;
  for (const c of candles) {
    if (c.time < from || c.time >= to) continue;
    result = result
      ? { high: Math.max(result.high, c.high), low: Math.min(result.low, c.low) }
      : { high: c.high, low: c.low };
  }
  return result;
};

/** Key names: pdh/pdl (day), pwh/pwl (week), pmh/pml (month), pqh/pql (quarter), pyh/pyl (year). */
export type PreviousLevels = Record<`p${"d" | "w" | "m" | "q" | "y"}${"h" | "l"}`, number | null>;

const LETTER: Record<LevelPeriod, "d" | "w" | "m" | "q" | "y"> = {
  day: "d",
  week: "w",
  month: "m",
  quarter: "q",
  year: "y",
};

/** High/low of the previous complete day, week, month, quarter and year before `at`. */
export const previousLevels = (candles: readonly Candle[], at: number): PreviousLevels => {
  const out = {} as PreviousLevels;
  for (const period of PERIODS) {
    const start = periodStart(period, at);
    const range = highLow(candles, periodStart(period, start - 1), start);
    const letter = LETTER[period];
    out[`p${letter}h`] = range?.high ?? null;
    out[`p${letter}l`] = range?.low ?? null;
  }
  return out;
};

export type SessionName = "asia" | "london" | "newyork";

/** Session windows in exchange-local time; UTC times follow each zone's daylight saving. */
export const SESSIONS: Record<SessionName, { timeZone: string; start: number; end: number }> = {
  asia: { timeZone: "Asia/Tokyo", start: 9 * 60, end: 15 * 60 },
  london: { timeZone: "Europe/London", start: 8 * 60, end: 16 * 60 + 30 },
  newyork: { timeZone: "America/New_York", start: 9 * 60 + 30, end: 16 * 60 },
};

const formatters = new Map<string, Intl.DateTimeFormat>();
const zoneParts = (time: number, timeZone: string) => {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, format);
  }
  const parts = format.formatToParts(new Date(time));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return {
    y: get("year"),
    m: get("month") - 1,
    d: get("day"),
    minutes: get("hour") * 60 + get("minute"),
    asUtc: Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    ),
  };
};

/** Whether `time` lies inside the session window of its own local day. */
export const inSession = (time: number, session: SessionName): boolean => {
  const { timeZone, start, end } = SESSIONS[session];
  const { minutes } = zoneParts(time, timeZone);
  return minutes >= start && minutes < end;
};

/** Epoch ms of `minutes` after local midnight of y-m-d in `timeZone` (d may over/underflow). */
const zonedTime = (y: number, m: number, d: number, minutes: number, timeZone: string): number => {
  const guess = Date.UTC(y, m, d, 0, minutes);
  // Offset at the guess, then once more at the corrected time to settle around DST changes.
  const first = guess - (zoneParts(guess, timeZone).asUtc - guess);
  return guess - (zoneParts(first, timeZone).asUtc - first);
};

export interface SessionRange extends HighLow {
  start: number;
  end: number;
  /** True while `at` is inside the session, false for the last finished one. */
  active: boolean;
}

/**
 * High/low of the current session if `at` is inside it, otherwise of the most recent one that
 * already started. Only candles opened before `at` count, so a backtest never sees the future.
 * Weekends are not skipped: without candles the result is null.
 */
export const sessionRange = (
  candles: readonly Candle[],
  at: number,
  session: SessionName,
): SessionRange | null => {
  const { timeZone, start, end } = SESSIONS[session];
  const { y, m, d } = zoneParts(at, timeZone);
  let day = d;
  if (zonedTime(y, m, day, start, timeZone) > at) day -= 1;
  const from = zonedTime(y, m, day, start, timeZone);
  const to = zonedTime(y, m, day, end, timeZone);
  const range = highLow(candles, from, Math.min(to, at));
  return range ? { ...range, start: from, end: to, active: at < to } : null;
};
