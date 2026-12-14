import { Bar } from "./trainer-bars";

// Higher-timeframe context levels for the trainer: previous day / week / month /
// year highs & lows, plus the current year's high & low so far. All boundaries
// are on the UTC calendar grid (the replay data is UTC-stamped).

export type Level = { label: string; price: number };
export type LevelGroups = { day: boolean; week: boolean; month: boolean; year: boolean };
export const NO_LEVELS: LevelGroups = { day: false, week: false, month: false, year: false };

const DAY = 86_400_000;
const startOfDayUTC = (t: number) => Math.floor(t / DAY) * DAY;
function startOfWeekUTC(t: number) {
  const d = startOfDayUTC(t);
  const monOffset = (new Date(d).getUTCDay() + 6) % 7; // Mon = 0
  return d - monOffset * DAY;
}
function startOfMonthUTC(t: number) {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}
function startOfYearUTC(t: number) {
  return Date.UTC(new Date(t).getUTCFullYear(), 0, 1);
}

// high/low of the bars in [from, to); null if that window has no bars (gaps/weekends)
function hl(bars: Bar[], from: number, to: number): { hi: number; lo: number } | null {
  let hi = -Infinity,
    lo = Infinity;
  for (const b of bars) {
    if (b.timestamp < from || b.timestamp >= to) continue;
    if (b.high > hi) hi = b.high;
    if (b.low < lo) lo = b.low;
  }
  return hi > lo ? { hi, lo } : null;
}

export function computeLevels(bars: Bar[], asOf: number, groups: LevelGroups): Level[] {
  const past = bars.filter((b) => b.timestamp <= asOf);
  if (!past.length) return [];
  const out: Level[] = [];

  if (groups.day) {
    // previous day that actually has data (skips weekends / holidays for indices)
    let end = startOfDayUTC(asOf);
    for (let i = 0; i < 8; i++) {
      const r = hl(past, end - DAY, end);
      if (r) {
        out.push({ label: "PDH", price: r.hi }, { label: "PDL", price: r.lo });
        break;
      }
      end -= DAY;
    }
  }
  if (groups.week) {
    const wk = startOfWeekUTC(asOf);
    const r = hl(past, wk - 7 * DAY, wk);
    if (r) out.push({ label: "PWH", price: r.hi }, { label: "PWL", price: r.lo });
  }
  if (groups.month) {
    const m = startOfMonthUTC(asOf);
    const prev = new Date(m);
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    const r = hl(past, prev.getTime(), m);
    if (r) out.push({ label: "PMH", price: r.hi }, { label: "PML", price: r.lo });
  }
  if (groups.year) {
    const y = startOfYearUTC(asOf);
    const prevY = Date.UTC(new Date(y).getUTCFullYear() - 1, 0, 1);
    const rp = hl(past, prevY, y);
    if (rp) out.push({ label: "PYH", price: rp.hi }, { label: "PYL", price: rp.lo });
    const rc = hl(past, y, asOf + 1);
    if (rc) out.push({ label: "CYH", price: rc.hi }, { label: "CYL", price: rc.lo });
  }
  return out;
}
