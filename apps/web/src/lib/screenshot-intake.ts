import { isTypingTarget } from "./backtest-keys";

/** Image types that can be pasted or dropped. The server still checks the bytes. */
export const SCREENSHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Open menus, lists and editable widgets use plain keys and paste themselves. */
const WIDGET_SELECTOR =
  "[role='combobox'],[role='listbox'],[role='menu'],[role='menuitem'],[contenteditable]";

/**
 * The page-wide screenshot catcher stays out of fields, editors, dialogs, open menus and the
 * attachment drop zone, which has its own handler.
 */
export function intakeTargetAllowed(
  target: { closest(selector: string): unknown } | null,
): boolean {
  if (!target) return true;
  return !(
    isTypingTarget(target) ||
    target.closest(WIDGET_SELECTOR) ||
    target.closest("[data-screenshot-zone]")
  );
}

export function imageFilesFrom(
  items: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }>,
): File[] {
  return Array.from(items)
    .filter((item) => item.kind === "file" && SCREENSHOT_TYPES.includes(item.type))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

/** The owner implied by the open page: trade, journal day or plan. */
export function pageContextFor(
  pathname: string,
  search: string,
): { tradeId?: string; planId?: string; date?: string } {
  const [, section, rest] = pathname.split("/");
  try {
    if (section === "trades" && rest) return { tradeId: decodeURIComponent(rest) };
    if (section === "journal" && rest && /^\d{4}-\d{2}-\d{2}$/.test(rest)) return { date: rest };
  } catch {
    return {};
  }
  if (section === "plans") {
    const plan = new URLSearchParams(search).get("plan");
    if (plan) return { planId: plan };
  }
  return {};
}
