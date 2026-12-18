import { afterEach, describe, expect, it, vi } from "vitest";
import { storeDrawings } from "@/components/backtest/drawings";

function fakeStorage(full = false) {
  const data = new Map<string, string>();
  return {
    data,
    setItem: (k: string, v: string) => {
      if (full) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}
afterEach(() => vi.unstubAllGlobals());

describe("storeDrawings (BT-64)", () => {
  it("stores the drawings and reports success", () => {
    const s = fakeStorage();
    vi.stubGlobal("localStorage", s);
    expect(storeDrawings("k", '[{"name":"x"}]')).toBe(true);
    expect(s.data.get("k")).toBe('[{"name":"x"}]');
  });
  it("removes the key when no drawing is left", () => {
    const s = fakeStorage();
    s.data.set("k", "old");
    vi.stubGlobal("localStorage", s);
    expect(storeDrawings("k", "[]")).toBe(true);
    expect(s.data.has("k")).toBe(false);
  });
  it("reports a full or blocked storage instead of swallowing it", () => {
    vi.stubGlobal("localStorage", fakeStorage(true));
    expect(storeDrawings("k", '[{"name":"x"}]')).toBe(false);
  });
});
