/** Ramp step for a calendar or heatmap cell: share of the largest absolute result (spec 13). */
export function heatToken(value: number, max: number): string {
  if (!value) return "var(--heat-0)";
  const step = Math.min(4, Math.ceil((Math.abs(value) / (max || Math.abs(value))) * 4));
  return `var(--heat-${value > 0 ? "profit" : "loss"}-${step})`;
}
