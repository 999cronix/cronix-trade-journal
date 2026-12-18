// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeDrawings } from "@/components/backtest/drawings";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("storeDrawings (BT-64)", () => {
  it("stores the drawings and reports success", () => {
    expect(storeDrawings("k", '[{"name":"x"}]')).toBe(true);
    expect(localStorage.getItem("k")).toBe('[{"name":"x"}]');
  });
  it("removes the key when no drawing is left", () => {
    localStorage.setItem("k", "old");
    expect(storeDrawings("k", "[]")).toBe(true);
    expect(localStorage.getItem("k")).toBeNull();
  });
  it("reports a full or blocked storage instead of swallowing it", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(storeDrawings("k", '[{"name":"x"}]')).toBe(false);
  });
});
