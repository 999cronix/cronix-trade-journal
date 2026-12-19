/** Short text alternative for a chart (A11Y-68). Pass `format: null` to keep amounts out. */
export function chartSummary(
  label: string,
  values: number[],
  format: ((value: number) => string) | null,
): string {
  if (!values.length) return `${label}: no data.`;
  const count = `${label}: ${values.length} points`;
  if (!format) return `${count}. Amounts hidden.`;
  return `${count}, latest ${format(values.at(-1)!)}, lowest ${format(Math.min(...values))}, highest ${format(Math.max(...values))}.`;
}
