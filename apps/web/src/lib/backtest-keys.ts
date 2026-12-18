// Keyboard shortcuts of the replay: B / S for the ticket, Option+T / H / F for drawing tools,
// P for a chart screenshot.
// Matched on the physical key (`code`): on macOS Option+T types "†", so `key` would not match.

export type KeyAction =
  | { type: "ticket"; dir: "LONG" | "SHORT" }
  | { type: "tool"; toolId: "trend" | "hline" | "fib" }
  | { type: "shot" };

export type KeyLike = {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
};

const TOOL_BY_CODE = { KeyT: "trend", KeyH: "hline", KeyF: "fib" } as const;

/** The replay action a key press asks for, or null when it is not one of ours. */
export function shortcutAction(e: KeyLike, opts: { singleKeys?: boolean } = {}): KeyAction | null {
  if (e.repeat) return null;
  // B / S / P are single-character keys: they can be switched off (WCAG 2.1.4)
  const bare = (opts.singleKeys ?? true) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  if (bare && e.code === "KeyB") return { type: "ticket", dir: "LONG" };
  if (bare && e.code === "KeyS") return { type: "ticket", dir: "SHORT" };
  if (bare && e.code === "KeyP") return { type: "shot" };
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code in TOOL_BY_CODE) {
    return { type: "tool", toolId: TOOL_BY_CODE[e.code as keyof typeof TOOL_BY_CODE] };
  }
  return null;
}

/** Space without a modifier: the one other single-character shortcut (play / pause). */
export const isSingleCharacterKey = (e: KeyLike) =>
  e.key === " " && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

/** Holding Space (or Shift+Down) repeats keydown: that must not toggle play/pause again. */
export const isRepeatedToggle = (e: KeyLike) =>
  !!e.repeat && (e.key === " " || (e.shiftKey && e.key === "ArrowDown"));

/** True while focus is in a field, an editable area or a dialog: keys then type, not trade. */
export function isTypingTarget(el: { closest(selector: string): unknown } | null): boolean {
  return !!el?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']");
}
