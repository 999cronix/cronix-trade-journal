import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The seven text steps from globals.css are font sizes: without this, tailwind-merge reads
// `text-body` as a colour and drops it next to `text-muted-foreground`.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["meta", "body", "read", "title", "heading", "figure-sm", "figure"] }],
    },
  },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const currencyFormatters = new Map<string, Intl.NumberFormat>();

/** The UI shows a real minus (U+2212); CSV/JSON exports and input fields stay ASCII and never use these formatters. */
const MINUS = "\u2212";
const typographicMinus = (text: string): string => text.replace(/^-/, MINUS);

/** Signed money — the sign is ALWAYS in the text; color never carries P&L alone. */
export const fmtMoney = (value: number, currency = "USD"): string => {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      signDisplay: "exceptZero",
    });
    currencyFormatters.set(currency, formatter);
  }
  return typographicMinus(formatter.format(value));
};

/** R multiple with sign and two decimals, e.g. "+1.50R" or "\u22121.50R". */
export const fmtR = (r: number): string => {
  const text = r.toFixed(2);
  return typographicMinus(`${r >= 0 ? "+" : ""}${text}R`);
};

const numberFormatters = new Map<number, Intl.NumberFormat>();
export const fmtNumber = (value: number, digits = 2): string => {
  let formatter = numberFormatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: digits });
    numberFormatters.set(digits, formatter);
  }
  return formatter.format(value);
};

export const fmtPercent = (value: number | null, digits = 1): string =>
  value === null ? "–" : `${(value * 100).toFixed(digits)}%`;

export const fmtDuration = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined) return "–";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "< 1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

export const pnlClass = (value: number): string =>
  value > 0 ? "text-profit-text" : value < 0 ? "text-loss-text" : "text-muted-foreground";

/** ISO instant -> the local `datetime-local` string a native date/time input needs. */
export const toLocalInputValue = (iso: string): string => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Number() but also accepts a comma as the decimal separator, for locales that type "1,6". */
export const parseDecimal = (value: string): number => Number(value.trim().replace(",", "."));
