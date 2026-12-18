import { describe, expect, it } from "vitest";
import {
  isRepeatedToggle,
  isSingleCharacterKey,
  isTypingTarget,
  shortcutAction,
  type KeyLike,
} from "@/lib/backtest-keys";

const key = (code: string, mods: Partial<KeyLike> = {}, k = ""): KeyLike => ({
  key: k,
  code,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe("shortcutAction", () => {
  it("B buys and S sells, matched on the physical key", () => {
    expect(shortcutAction(key("KeyB", {}, "b"))).toEqual({ type: "ticket", dir: "LONG" });
    expect(shortcutAction(key("KeyS", {}, "s"))).toEqual({ type: "ticket", dir: "SHORT" });
  });

  it("Option+T, Option+H and Option+F arm the trend line, horizontal line and fib", () => {
    // on macOS Option+T types "†": the match must use the code, not the key
    expect(shortcutAction(key("KeyT", { altKey: true }, "†"))).toEqual({
      type: "tool",
      toolId: "trend",
    });
    expect(shortcutAction(key("KeyH", { altKey: true }, "˙"))).toEqual({
      type: "tool",
      toolId: "hline",
    });
    expect(shortcutAction(key("KeyF", { altKey: true }, "ƒ"))).toEqual({
      type: "tool",
      toolId: "fib",
    });
  });

  it("returns null for browser and OS combinations and modifier clashes", () => {
    expect(shortcutAction(key("KeyS", { metaKey: true }, "s"))).toBeNull(); // Cmd+S
    expect(shortcutAction(key("KeyB", { ctrlKey: true }, "b"))).toBeNull(); // Ctrl+B
    expect(shortcutAction(key("KeyB", { shiftKey: true }, "B"))).toBeNull();
    expect(shortcutAction(key("KeyT", {}, "t"))).toBeNull(); // T without Option
    expect(shortcutAction(key("KeyT", { altKey: true, shiftKey: true }, "Ë"))).toBeNull();
    expect(shortcutAction(key("KeyZ", { metaKey: true }, "z"))).toBeNull(); // Cmd+Z
  });

  it("ignores auto-repeat and other keys", () => {
    expect(shortcutAction({ ...key("KeyB", {}, "b"), repeat: true })).toBeNull();
    expect(shortcutAction(key("Space", {}, " "))).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is false without a target", () => {
    expect(isTypingTarget(null)).toBe(false);
  });

  it("is true when the target sits inside a field, editable area or dialog", () => {
    expect(isTypingTarget({ closest: () => ({}) })).toBe(true);
  });

  it("is false when no field, editable area or dialog matches", () => {
    expect(isTypingTarget({ closest: () => null })).toBe(false);
  });

  it("guards the same selector as before: inputs, editables and dialogs", () => {
    let selector = "";
    isTypingTarget({
      closest: (s: string) => {
        selector = s;
        return null;
      },
    });
    expect(selector).toContain("input");
    expect(selector).toContain("textarea");
    expect(selector).toContain("select");
    expect(selector).toContain("contenteditable");
    expect(selector).toContain("[role='dialog']");
  });
});

describe("screenshot key and held keys", () => {
  it("P takes a chart screenshot, only without modifiers and not on auto-repeat", () => {
    expect(shortcutAction(key("KeyP", {}, "p"))).toEqual({ type: "shot" });
    expect(shortcutAction(key("KeyP", { metaKey: true }, "p"))).toBeNull(); // Cmd+P prints
    expect(shortcutAction({ ...key("KeyP", {}, "p"), repeat: true })).toBeNull();
  });

  it("a held Space or Shift+Down does not flip play/pause again and again", () => {
    expect(isRepeatedToggle({ ...key("Space", {}, " "), repeat: true })).toBe(true);
    expect(
      isRepeatedToggle({ ...key("ArrowDown", { shiftKey: true }, "ArrowDown"), repeat: true }),
    ).toBe(true);
    expect(isRepeatedToggle(key("Space", {}, " "))).toBe(false);
    expect(isRepeatedToggle({ ...key("ArrowRight", {}, "ArrowRight"), repeat: true })).toBe(false);
  });
});

describe("single-character shortcuts can be switched off (A11Y-28)", () => {
  it("B, S and P do nothing when switched off, modified shortcuts still work", () => {
    expect(shortcutAction(key("KeyB", {}, "b"), { singleKeys: false })).toBeNull();
    expect(shortcutAction(key("KeyS", {}, "s"), { singleKeys: false })).toBeNull();
    expect(shortcutAction(key("KeyP", {}, "p"), { singleKeys: false })).toBeNull();
    expect(shortcutAction(key("KeyT", { altKey: true }, "†"), { singleKeys: false })).toEqual({
      type: "tool",
      toolId: "trend",
    });
  });

  it("stays on by default", () => {
    expect(shortcutAction(key("KeyB", {}, "b"))).toEqual({ type: "ticket", dir: "LONG" });
  });

  it("Space is a single-character key, arrows and Shift+Down are not", () => {
    expect(isSingleCharacterKey(key("Space", {}, " "))).toBe(true);
    expect(isSingleCharacterKey(key("Space", { ctrlKey: true }, " "))).toBe(false);
    expect(isSingleCharacterKey(key("ArrowRight", {}, "ArrowRight"))).toBe(false);
    expect(isSingleCharacterKey(key("ArrowDown", { shiftKey: true }, "ArrowDown"))).toBe(false);
  });
});
