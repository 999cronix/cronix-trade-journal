// Trading sessions for the replay chart: the high and low of each session, drawn as lines
// over the session's own span. Windows are in New York time so daylight saving is handled.

export interface Session {
  name: "Asia" | "London" | "NY";
  /** minutes after New York midnight, [from, to) */
  from: number;
  to: number;
  color: string;
}
export const SESSIONS: Session[] = [
  { name: "Asia", from: 20 * 60, to: 24 * 60, color: "#a78bfa" },
  { name: "London", from: 2 * 60, to: 5 * 60, color: "#38bdf8" },
  { name: "NY", from: 9 * 60 + 30, to: 11 * 60, color: "#f59e0b" },
];

export interface SessionRange {
  session: Session;
  /** indexes into the bars given, inclusive */
  startIdx: number;
  endIdx: number;
  hi: number;
  lo: number;
}

const HOUR = 3_600_000;
const offsets = new Map<number, number>();
const nyFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});
/** New York offset from UTC in ms at time t, cached per UTC hour. */
export function nyOffset(t: number): number {
  const key = Math.floor(t / HOUR);
  let off = offsets.get(key);
  if (off === undefined) {
    const parts = nyFormat.formatToParts(key * HOUR);
    const part = (type: string) => Number(parts.find((x) => x.type === type)?.value);
    const asUtc = Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour"),
      part("minute"),
    );
    off = asUtc - key * HOUR;
    offsets.set(key, off);
  }
  return off;
}

/** Minutes after New York midnight at time t. */
export const nyMinuteOfDay = (t: number) => Math.floor((t + nyOffset(t)) / 60_000) % 1440;

/** Every session found in the bars (ascending), with its high and low so far. */
export function sessionRanges(bars: { timestamp: number; high: number; low: number }[]) {
  const out: SessionRange[] = [];
  const open = new Map<string, SessionRange>();
  bars.forEach((b, i) => {
    const local = b.timestamp + nyOffset(b.timestamp);
    const day = Math.floor(local / 86_400_000);
    const minute = Math.floor(local / 60_000) % 1440;
    for (const s of SESSIONS) {
      if (minute < s.from || minute >= s.to) continue;
      const key = `${s.name}:${day}`;
      const r = open.get(key);
      if (r) {
        r.endIdx = i;
        r.hi = Math.max(r.hi, b.high);
        r.lo = Math.min(r.lo, b.low);
      } else {
        const fresh = { session: s, startIdx: i, endIdx: i, hi: b.high, lo: b.low };
        open.set(key, fresh);
        out.push(fresh);
      }
    }
  });
  return out;
}
