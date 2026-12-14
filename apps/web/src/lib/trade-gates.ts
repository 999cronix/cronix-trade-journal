/**
 * Pure rules for the moments after the entry (WB-17 to WB-19): the check before an add or a
 * partial, the buffer after a stop-out, and the equilibrium chip. Nothing here blocks the
 * account; the cockpit only shows what these functions say.
 */
import { safeJsonParse } from "./safe-json";
import type { Rulebook } from "./rulebook";

// ---------- WB-17 add and partial check ----------

export type AddKind = "add" | "partial";
export const ADD_QUESTIONS = [
  { id: "thesis", text: "Does price still support my original thesis?" },
  { id: "profit", text: "Is enough profit locked in to justify more exposure?" },
  {
    id: "worst-case",
    text: "If price reverses immediately, is the worst case still acceptable?",
  },
  { id: "rr", text: "Does the updated risk-to-reward still make sense?" },
] as const;
export type AddQuestionId = (typeof ADD_QUESTIONS)[number]["id"];
export type AddAnswers = Partial<Record<AddQuestionId, boolean>>;

export interface AddCheckEntry {
  at: string;
  kind: AddKind;
  answers: AddAnswers;
  allowed: boolean;
  /** Worst case after the add in dollars, when it could be computed. */
  newRiskUsd?: number | null;
}

export const isAveragingDown = (
  direction: "long" | "short",
  avgEntry: number,
  addPrice: number,
): boolean => (direction === "long" ? addPrice < avgEntry : addPrice > avgEntry);

/**
 * An add needs four Yes, a partial only question 1. Averaging down is a rule break and never
 * allowed. `hold` is true once a No is given ("hold what you have").
 */
export function addCheckState(kind: AddKind, answers: AddAnswers, averagingDown: boolean) {
  const needed = kind === "partial" ? ADD_QUESTIONS.slice(0, 1) : ADD_QUESTIONS;
  const no = needed.filter((q) => answers[q.id] === false).map((q) => q.id);
  const open = needed.filter((q) => answers[q.id] === undefined).map((q) => q.id);
  const ruleBreak = kind === "add" && averagingDown;
  return {
    allowed: no.length === 0 && open.length === 0 && !ruleBreak,
    hold: no.length > 0,
    ruleBreak,
    no,
    open,
  };
}

export interface WorstCaseInput {
  direction: "long" | "short";
  avgEntry: number;
  quantity: number;
  addPrice: number;
  addQuantity: number;
  stop: number;
  perPoint: number;
  /** Profit already taken out, in dollars. */
  secured: number;
  originalRisk: number | null;
}

/** newRisk = |new average - stop| x new size x point value - secured profit. */
export function newWorstCase(i: WorstCaseInput) {
  const quantity = i.quantity + i.addQuantity;
  const avgEntry = (i.avgEntry * i.quantity + i.addPrice * i.addQuantity) / quantity;
  const riskUsd = Math.abs(avgEntry - i.stop) * quantity * i.perPoint - i.secured;
  return {
    avgEntry,
    quantity,
    riskUsd,
    overOriginal: i.originalRisk !== null && riskUsd > i.originalRisk,
  };
}

/** The rulebook minimum R:R for the instrument, or null when none is set. */
export function minRrFor(rb: Rulebook, symbol: string): number | null {
  const s = symbol.toUpperCase();
  if (/(USDT|USDC|PERP|^BTC|^ETH|^SOL|^XRP)/.test(s)) return rb.minRr.crypto;
  if (/^(XAU|GC|MGC|GOLD)/.test(s)) return rb.minRr.gold;
  return rb.minRr.futures;
}

export function parseAddChecks(raw: string): AddCheckEntry[] {
  const list = safeJsonParse<unknown>(raw, []);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (e): e is AddCheckEntry =>
      typeof e === "object" &&
      e !== null &&
      typeof (e as AddCheckEntry).at === "string" &&
      ((e as AddCheckEntry).kind === "add" || (e as AddCheckEntry).kind === "partial") &&
      typeof (e as AddCheckEntry).allowed === "boolean" &&
      typeof (e as AddCheckEntry).answers === "object" &&
      (e as AddCheckEntry).answers !== null,
  );
}

/** Validates a log sent by the client before it is stored. */
export function validAddChecks(value: unknown): value is AddCheckEntry[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    parseAddChecks(JSON.stringify(value)).length === value.length
  );
}

// ---------- WB-18 stop-out buffer ----------

export interface LastClosed {
  key: string;
  status: string;
  closedAt: string | null;
}

/**
 * After a stop-out, no changes to the other open positions for `bufferMin` minutes. Active only
 * for a loss, inside the buffer, with another position open.
 */
export function stopoutBuffer(
  nowMs: number,
  last: LastClosed | null,
  bufferMin: number,
  otherOpen: number,
): { active: boolean; ago: number; left: number } {
  const off = { active: false, ago: 0, left: 0 };
  if (!last || last.status !== "loss" || !last.closedAt || otherOpen < 1) return off;
  const minutes = (nowMs - Date.parse(last.closedAt)) / 60_000;
  if (!(minutes >= 0) || minutes >= bufferMin) return off;
  return { active: true, ago: Math.floor(minutes), left: Math.ceil(bufferMin - minutes) };
}

// ---------- WB-19 equilibrium chip ----------

/** The chip shows once per plan while price sits in the band around the middle of the range. */
export function eqChipState(i: {
  enabled: boolean;
  dismissed: boolean;
  high: number | null;
  low: number | null;
  price: number | null;
  band: [number, number];
}): { show: boolean; level: number | null } {
  if (i.high === null || i.low === null || i.high <= i.low) return { show: false, level: null };
  const level = (i.high + i.low) / 2;
  if (!i.enabled || i.dismissed || i.price === null) return { show: false, level };
  const pos = ((i.price - i.low) / (i.high - i.low)) * 100;
  return { show: pos >= i.band[0] && pos <= i.band[1], level };
}
