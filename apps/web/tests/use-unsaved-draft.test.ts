import { describe, expect, it } from "vitest";
import {
  clearDraft,
  createDraftGuard,
  draftStorageKey,
  isDraftEmpty,
  readDraft,
  writeDraft,
} from "../src/lib/use-unsaved-draft";

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
};

describe("unsaved draft storage", () => {
  it("round-trips a draft under a namespaced key", () => {
    const store = memory();
    writeDraft(store, "quick-trade", { symbol: "NQ" });
    expect(draftStorageKey("quick-trade")).toBe("tj:draft:quick-trade");
    expect(readDraft(store, "quick-trade")).toEqual({ symbol: "NQ" });
    clearDraft(store, "quick-trade");
    expect(readDraft(store, "quick-trade")).toBeNull();
  });

  it("ignores corrupt JSON and storage errors", () => {
    const store = memory();
    store.setItem("tj:draft:x", "{nope");
    expect(readDraft(store, "x")).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readDraft(broken, "x")).toBeNull();
    expect(() => writeDraft(broken, "x", { a: 1 })).not.toThrow();
  });

  it("treats blank values as empty", () => {
    expect(isDraftEmpty({ a: "", b: "  ", c: [] })).toBe(true);
    expect(isDraftEmpty({ a: "x" })).toBe(false);
  });
});

describe("draft guard (beforeunload)", () => {
  it("is dirty while there is content, and not after a discard on the same value", () => {
    const guard = createDraftGuard();
    const value = { symbol: "NQ" };
    expect(guard.isDirty(value, true)).toBe(true);
    guard.discard();
    // A re-render (e.g. busy flips back) with the very same value must not warn on reload.
    expect(guard.isDirty(value, true)).toBe(false);
    expect(guard.isDirty(value, true)).toBe(false);
  });

  it("warns again once the user changes the value after a discard", () => {
    const guard = createDraftGuard();
    guard.isDirty({ symbol: "NQ" }, true);
    guard.discard();
    expect(guard.isDirty({ symbol: "ES" }, true)).toBe(true);
  });

  it("is never dirty when disabled or empty", () => {
    const guard = createDraftGuard();
    expect(guard.isDirty({ symbol: "NQ" }, false)).toBe(false);
    expect(guard.isDirty({ symbol: "" }, true)).toBe(false);
  });
});
