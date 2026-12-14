/** One-line trade entry such as `NQ long 21500 sl 21450 tp 21600 1R` (symbols: NQ, ES, XAUUSD, BTCUSDT…). */

export type QuickTradeParse =
  | {
      ok: true;
      symbol: string;
      direction: "long" | "short";
      entry: number;
      stop?: number;
      target?: number;
      quantity?: number;
      /** Planned risk in R as typed (`0.5R`). */
      riskR?: number;
      stopDistance?: number;
      /** Reward to risk of the typed target, when stop and target are both present. */
      rewardR?: number;
      warnings: string[];
    }
  | { ok: false; error: string };

const USAGE = "Type e.g. NQ long 21500 sl 21450 tp 21600 1R";
const DIRECTIONS: Record<string, "long" | "short"> = {
  long: "long",
  buy: "long",
  short: "short",
  sell: "short",
};
const STOP_WORDS = new Set(["sl", "stop"]);
const TARGET_WORDS = new Set(["tp", "target", "ziel"]);
const QTY_WORDS = new Set(["qty", "size"]);

/** `21500`, `2350,5`, `95.000,5`: the last separator is the decimal one when both are present. */
function toNumber(token: string): number | null {
  if (!/^\d[\d.,]*$/.test(token)) return null;
  const lastDot = token.lastIndexOf(".");
  const lastComma = token.lastIndexOf(",");
  let text = token;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    text = token.split(decimal === "." ? "," : ".").join("");
    if (decimal === ",") text = text.replace(",", ".");
  } else {
    text = token.replace(",", ".");
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** One separator followed by exactly three digits and a short whole part: 95,000 / 1.000. */
const AMBIGUOUS = /^\d{1,3}[.,]\d{3}$/;
const round = (value: number) => Number(value.toPrecision(10));

export function parseQuickTradeLine(input: string): QuickTradeParse {
  const tokens = input
    .trim()
    .split(/\s+/)
    .filter((token) => token && token !== "@");
  if (tokens.length === 0) return { ok: false, error: USAGE };

  const ambiguous = tokens.slice(2).some((token) => AMBIGUOUS.test(token));
  if (ambiguous) return { ok: false, error: "Write 95000 or 95,000.5 – ambiguous separator" };
  const symbol = tokens[0]!.toUpperCase();
  if (!/^[A-Z][A-Z0-9._-]*$/.test(symbol)) return { ok: false, error: USAGE };
  const direction = DIRECTIONS[tokens[1]?.toLowerCase() ?? ""];
  if (!direction) return { ok: false, error: `Say long or short after ${symbol}.` };

  let entry: number | undefined;
  let stop: number | undefined;
  let target: number | undefined;
  let quantity: number | undefined;
  let riskR: number | undefined;
  for (let i = 2; i < tokens.length; i++) {
    const token = tokens[i]!;
    const word = token.toLowerCase();
    const next = tokens[i + 1] ? toNumber(tokens[i + 1]!) : null;
    const risk = /^(\d[\d.,]*)r$/i.exec(token);
    const times = /^(\d[\d.,]*)x$/i.exec(token);
    if (STOP_WORDS.has(word) || TARGET_WORDS.has(word) || QTY_WORDS.has(word)) {
      if (next === null) return { ok: false, error: `Give a number after ${token}.` };
      if (STOP_WORDS.has(word)) stop = next;
      else if (TARGET_WORDS.has(word)) target = next;
      else quantity = next;
      i++;
    } else if (risk && toNumber(risk[1]!) !== null) riskR = toNumber(risk[1]!)!;
    else if (times && toNumber(times[1]!) !== null) quantity = toNumber(times[1]!)!;
    else if (entry === undefined && toNumber(token) !== null) entry = toNumber(token)!;
    else return { ok: false, error: `Could not read "${token}". ${USAGE}` };
  }
  if (entry === undefined) return { ok: false, error: `Add the entry price after ${direction}.` };

  const warnings: string[] = [];
  const long = direction === "long";
  if (stop !== undefined && (long ? stop >= entry : stop <= entry))
    warnings.push(`Stop is ${long ? "above" : "below"} the entry of a ${direction}.`);
  if (target !== undefined && (long ? target <= entry : target >= entry))
    warnings.push(`Target is ${long ? "below" : "above"} the entry of a ${direction}.`);
  const stopDistance = stop === undefined ? undefined : round(Math.abs(entry - stop));
  const rewardR =
    stopDistance && target !== undefined && warnings.length === 0
      ? round(Math.abs(target - entry) / stopDistance)
      : undefined;

  return {
    ok: true,
    symbol,
    direction,
    entry,
    ...(stop !== undefined && { stop }),
    ...(target !== undefined && { target }),
    ...(quantity !== undefined && { quantity }),
    ...(riskR !== undefined && { riskR }),
    ...(stopDistance !== undefined && { stopDistance }),
    ...(rewardR !== undefined && { rewardR }),
    warnings,
  };
}

const QUICK_LINE = /^\[quick\] .*(\n|$)/m;

/** Puts `[quick] SL … · TP … · R …` in front of the notes, replacing only an earlier marked line. */
export function withQuickLine(
  notes: string,
  parsed: Extract<QuickTradeParse, { ok: true }>,
): string {
  const parts = [
    parsed.stop !== undefined && `SL ${parsed.stop}`,
    parsed.target !== undefined && `TP ${parsed.target}`,
    parsed.riskR !== undefined && `R ${parsed.riskR}`,
  ].filter(Boolean);
  if (parts.length === 0) return notes.replace(QUICK_LINE, "");
  const line = `[quick] ${parts.join(" · ")}\n`;
  return QUICK_LINE.test(notes) ? notes.replace(QUICK_LINE, line) : line + notes;
}
