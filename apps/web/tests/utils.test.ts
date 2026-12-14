import { describe, it, expect } from "vitest";
import { cn, fmtMoney, fmtR, parseDecimal } from "@/lib/utils";

describe("parseDecimal", () => {
  it("accepts a dot decimal separator, like Number()", () => {
    expect(parseDecimal("1.6")).toBe(1.6);
    expect(parseDecimal("30512")).toBe(30512);
  });

  it("accepts a comma decimal separator, e.g. German locale input", () => {
    expect(parseDecimal("1,6")).toBe(1.6);
    expect(parseDecimal("0,25")).toBe(0.25);
  });

  it("matches Number()'s own quirks: empty string is 0, non-numeric text is NaN", () => {
    expect(parseDecimal("")).toBe(0);
    expect(parseDecimal("abc")).toBeNaN();
  });
});

describe("cn with the seven text steps", () => {
  const steps = ["meta", "body", "read", "title", "heading", "figure-sm", "figure"];
  it("keeps a text step next to a colour class, in either order", () => {
    for (const step of steps) {
      expect(cn(`text-${step}`, "text-muted-foreground")).toBe(
        `text-${step} text-muted-foreground`,
      );
      expect(cn("text-muted-foreground", `text-${step}`)).toBe(
        `text-muted-foreground text-${step}`,
      );
    }
  });
  it("lets a later size replace an earlier one", () => {
    expect(cn("text-body", "text-title")).toBe("text-title");
    expect(cn("text-sm", "text-meta")).toBe("text-meta");
  });
});

describe("fmtMoney", () => {
  it("shows a real minus sign (U+2212) for losses, never an ASCII hyphen", () => {
    expect(fmtMoney(-1234.5)).toBe("\u2212$1,234.50");
    expect(fmtMoney(-1234.5)).not.toContain("-");
  });
  it("always writes a plus for gains", () => {
    expect(fmtMoney(42)).toBe("+$42.00");
  });
  it("writes zero without a sign and keeps the currency of the account", () => {
    expect(fmtMoney(0)).toBe("$0.00");
    expect(fmtMoney(-5, "EUR")).toBe("\u2212\u20ac5.00");
  });
});

describe("fmtR", () => {
  it("shows a real minus sign for negative R multiples", () => {
    expect(fmtR(-1.5)).toBe("\u22121.50R");
  });
  it("writes a plus for positive R and two decimals", () => {
    expect(fmtR(2)).toBe("+2.00R");
  });
  it("treats zero as non-negative", () => {
    expect(fmtR(0)).toBe("+0.00R");
  });
});
