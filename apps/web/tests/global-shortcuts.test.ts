import { describe, expect, it } from "vitest";
import { globalShortcut } from "../src/lib/global-shortcuts";

const key = (
  k: string,
  extra: Partial<{
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    defaultPrevented: boolean;
    isComposing: boolean;
  }> = {},
) => ({
  defaultPrevented: false,
  isComposing: false,
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
});
const page = { closest: () => null };
const field = { closest: () => ({}) };

describe("globalShortcut", () => {
  it("opens the palette with Cmd/Ctrl+K, even while typing", () => {
    expect(globalShortcut(key("k", { metaKey: true }), field, "/trades")).toBe("palette");
    expect(globalShortcut(key("K", { ctrlKey: true }), page, "/")).toBe("palette");
  });

  it("opens a new trade with N and help with ?, only outside fields", () => {
    expect(globalShortcut(key("n"), page, "/")).toBe("new-trade");
    expect(globalShortcut(key("?", { shiftKey: true }), page, "/")).toBe("help");
    expect(globalShortcut(key("n"), field, "/")).toBeNull();
    expect(globalShortcut(key("?"), field, "/")).toBeNull();
  });

  it("ignores N with modifiers and leaves the backtest keys alone", () => {
    expect(globalShortcut(key("n", { metaKey: true }), page, "/")).toBeNull();
    expect(globalShortcut(key("n", { altKey: true }), page, "/")).toBeNull();
    expect(globalShortcut(key("n"), page, "/backtest")).toBeNull();
    expect(globalShortcut(key("n"), page, "/backtest/abc")).toBeNull();
    expect(globalShortcut(key("k", { metaKey: true }), page, "/backtest")).toBe("palette");
  });

  it("ignores N and ? inside comboboxes, listboxes, menus and contenteditable", () => {
    for (const role of ["combobox", "listbox", "menu", "menuitem", "contenteditable"]) {
      const widget = {
        closest: (selector: string) =>
          selector.includes(`[${role === "contenteditable" ? role : `role='${role}'`}`) ? {} : null,
      };
      expect(globalShortcut(key("n"), widget, "/")).toBeNull();
      expect(globalShortcut(key("?"), widget, "/")).toBeNull();
    }
  });

  it("ignores keys that were already handled or belong to IME composition", () => {
    expect(globalShortcut(key("n", { defaultPrevented: true }), page, "/")).toBeNull();
    expect(globalShortcut(key("n", { isComposing: true }), page, "/")).toBeNull();
    expect(globalShortcut(key("k", { metaKey: true, isComposing: true }), page, "/")).toBeNull();
  });
});
