import { describe, expect, it } from "vitest";
import { hasResettableFilters, resetFilterParams } from "../src/lib/filter-reset";

describe("filter reset", () => {
  it("drops filters and range but keeps the account selection and unrelated params", () => {
    const next = resetFilterParams(
      new URLSearchParams("accounts=a1&symbol=NQ&tag=fomo&from=2026-01-01&range=custom&plan=p1"),
    );
    expect(next.toString()).toBe("accounts=a1&plan=p1");
  });

  it("does not count accounts as something to reset", () => {
    expect(hasResettableFilters(new URLSearchParams("accounts=a1"))).toBe(false);
    expect(hasResettableFilters(new URLSearchParams("accounts=a1&symbol=NQ"))).toBe(true);
    expect(hasResettableFilters(new URLSearchParams("range=custom"))).toBe(true);
    expect(hasResettableFilters(new URLSearchParams("range=30d"))).toBe(false);
  });
});
