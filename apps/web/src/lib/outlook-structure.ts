/** Pure helpers for the outlook card (WB-25): where the price sits in a range, the MSS step. */

export interface Ranges {
  bigHigh: number | null;
  bigLow: number | null;
  innerHigh: number | null;
  innerLow: number | null;
}

/** (price - low) / (high - low) x 100; null without a price or with a flat or reversed range. */
export function rangePosition(
  price: number | null,
  high: number | null,
  low: number | null,
): number | null {
  if (price === null || high === null || low === null || high <= low) return null;
  return ((price - low) / (high - low)) * 100;
}

/** "Price at 44% of big range, 35% of inner range"; empty when no range has both values. */
export function positionLabel(price: number | null, r: Ranges): string {
  const parts = [
    ["big", rangePosition(price, r.bigHigh, r.bigLow)],
    ["inner", rangePosition(price, r.innerHigh, r.innerLow)],
  ].flatMap(([name, pos]) =>
    pos === null ? [] : [`${Math.round(pos as number)}% of ${name} range`],
  );
  return parts.length ? `Price at ${parts.join(", ")}` : "";
}

export const MSS_STEP = "MSS: displace pivot ___ with a body close";

/** The invalidation scenario: step 1 is always MSS (what the PDF says), the rest is Felix's. */
export function invalidationSteps(saved: string[]): string[] {
  return saved[0]?.startsWith("MSS") ? saved : [MSS_STEP, ...saved];
}

/** A typed number: empty is null (cleared), junk is undefined (do not save). */
export function parseLevel(raw: string): number | null | undefined {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}
