import type { PlanStatus } from "@/lib/trade-plan";

/**
 * Status badges are neutral (decision D-C3/D-C5): the word and the icon carry the state,
 * not a hue. Blue and green/red stay reserved for focus, selection and results.
 */
export const STATUS_STYLE: Record<PlanStatus, string> = {
  planned: "bg-secondary text-foreground",
  executed: "bg-secondary text-foreground",
  not_triggered: "bg-secondary text-foreground",
  missed: "bg-secondary text-foreground",
  cancelled: "bg-secondary text-muted-foreground",
};

/** Card outline: a hairline for settled plans, dashed for cancelled ones. */
export const STATUS_FRAME: Record<PlanStatus, string> = {
  planned: "",
  executed: "border-[var(--border-strong)]",
  not_triggered: "border-[var(--border-strong)]",
  missed: "border-[var(--border-strong)]",
  cancelled: "border-dashed",
};
export const STATUS_BAR: Record<PlanStatus, string> = STATUS_STYLE;
