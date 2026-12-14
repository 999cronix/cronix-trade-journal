/**
 * Flexible take-profit and management-step lists on a trade plan. Any number of rows, in the
 * order the trader wants; labels (TP1..TPn) come from the order.
 */
import { PLAN_STATUS_LABEL, type PlanStatus } from "./trade-plan";

export type StepAction =
  "move_sl" | "break_even" | "partial" | "trail" | "close" | "add_allowed" | "forced_exit" | "note";
export const STEP_ACTIONS: readonly StepAction[] = [
  "move_sl",
  "break_even",
  "partial",
  "trail",
  "close",
  "add_allowed",
  "forced_exit",
  "note",
];

export interface PlanTarget {
  price: number;
  closePct?: number;
  note?: string;
}

export interface PlanStep {
  when: string;
  action: StepAction;
  price?: number;
  pct?: number;
  /** WB-11: profit in R after which an add is allowed (action `add_allowed`). */
  r?: number;
  note?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const optText = (v: unknown, max: number) =>
  v === undefined || (typeof v === "string" && v.length <= max);
const optPct = (v: unknown) =>
  v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100);

export function validTargets(v: unknown): v is PlanTarget[] {
  return (
    Array.isArray(v) &&
    v.length <= 12 &&
    v.every(
      (t) =>
        isRecord(t) &&
        typeof t.price === "number" &&
        Number.isFinite(t.price) &&
        optPct(t.closePct) &&
        optText(t.note, 300),
    )
  );
}

export function validSteps(v: unknown): v is PlanStep[] {
  return (
    Array.isArray(v) &&
    v.length <= 30 &&
    v.every(
      (s) =>
        isRecord(s) &&
        typeof s.when === "string" &&
        s.when.length <= 300 &&
        STEP_ACTIONS.includes(s.action as StepAction) &&
        (s.price === undefined || Number.isFinite(s.price)) &&
        optPct(s.pct) &&
        (s.r === undefined || (typeof s.r === "number" && Number.isFinite(s.r) && s.r >= 0)) &&
        optText(s.note, 300),
    )
  );
}

/** Stored list, or the legacy single `target` as TP1 when no list is stored yet. */
export function parseTargets(json: string, legacyTarget: number | null): PlanTarget[] {
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(json);
  } catch {
    parsed = [];
  }
  if (validTargets(parsed) && parsed.length > 0) return parsed;
  return legacyTarget != null ? [{ price: legacyTarget }] : [];
}

/** The legacy `target` column keeps the first row's price. */
export function mirrorTarget(targets: PlanTarget[]): number | null {
  return targets[0]?.price ?? null;
}

export function targetLabel(i: number): string {
  return `TP${i + 1}`;
}

export function needsReason(status: PlanStatus): boolean {
  return status === "not_triggered" || status === "missed" || status === "cancelled";
}

export function transitionError(status: PlanStatus, reason: string): string | null {
  return needsReason(status) && !reason.trim()
    ? `Add a reason to mark the plan ${PLAN_STATUS_LABEL[status]}.`
    : null;
}
