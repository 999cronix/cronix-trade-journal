export const MONEY_MASK = "••••";

const AMOUNT =
  /(?:[+\-−]\s?)?[$€]\s?\d(?:[\d.,]*\d)?[kKMB]?|[+\-−]?\d(?:[\d.,]*\d)?\s?(?:€|\$|(?:USD|EUR)\b)/g;

/** Masks amounts inside composed text (server messages, AI answers). R and % stay readable. */
export const redactMoney = (text: string): string => text.replace(AMOUNT, MONEY_MASK);
