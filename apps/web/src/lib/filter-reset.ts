import { FILTER_KEYS } from "@cronix/journal-core";

/** The account selection is its own control, so a filter reset leaves it alone. */
const RESETTABLE = FILTER_KEYS.filter((key) => key !== "accounts");

export function hasResettableFilters(params: URLSearchParams): boolean {
  return RESETTABLE.some((key) => Boolean(params.get(key))) || params.get("range") === "custom";
}

export function resetFilterParams(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params.toString());
  RESETTABLE.forEach((key) => next.delete(key));
  next.delete("range");
  return next;
}
