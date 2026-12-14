/**
 * Keeps AI answers honest about numbers: every figure in an answer must come from the fact
 * sheet it was given. The model phrases; the journal computes. A number the facts don't
 * contain is treated as invented.
 */

/** Numbers written in a text: "30,512.25", "-7.34", "1.6R", "0.28%", "−64". */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/[-−]?\d[\d,']*(?:\.\d+)?/g)) {
    const raw = m[0].replace("−", "-").replace(/[,']/g, "");
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Small counts ("3 losses", "rule 2", "1 instruction") are phrasing, not data. */
const SMALL = 10;

/** Numbers of `answer` that no fact matches (sign ignored; rounding to 0–2 decimals allowed). */
export function ungroundedNumbers(answer: string, facts: string, small = SMALL): number[] {
  const known = numbersIn(facts).map(Math.abs);
  const matches = (n: number) =>
    known.some(
      (k) =>
        Math.abs(k - n) < 1e-9 ||
        [0, 1, 2].some((d) => Number(k.toFixed(d)) === n) ||
        // a rounded answer may drop the decimals of a big price
        (k >= 100 && Math.abs(k - n) <= 0.5 && Number.isInteger(n)),
    );
  const out = new Set<number>();
  for (const raw of numbersIn(answer)) {
    const n = Math.abs(raw);
    if (n <= small && Number.isInteger(n)) continue;
    if (!matches(n)) out.add(n);
  }
  return [...out];
}
