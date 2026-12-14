import { isTypingTarget } from "./backtest-keys";

export type GlobalShortcut = "palette" | "new-trade" | "help";

interface KeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
}

/** Widgets that use plain letters themselves (type-ahead in menus and lists, editable areas). */
const WIDGET_SELECTOR =
  "[role='combobox'],[role='listbox'],[role='menu'],[role='menuitem'],[contenteditable]";

/**
 * App-wide keys: Cmd/Ctrl+K works everywhere; N (new trade) and ? (shortcut list) only fire when no
 * field or dialog has focus. The backtest owns single keys (B/S, replay), so N is off there.
 */
export function globalShortcut(
  event: KeyLike,
  target: { closest(selector: string): unknown } | null,
  pathname: string,
): GlobalShortcut | null {
  if (event.defaultPrevented || event.isComposing) return null;
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && !event.altKey && key === "k") return "palette";
  if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(target)) return null;
  if (target?.closest(WIDGET_SELECTOR)) return null;
  if (event.key === "?") return "help";
  if (key === "n" && !pathname.startsWith("/backtest")) return "new-trade";
  return null;
}
