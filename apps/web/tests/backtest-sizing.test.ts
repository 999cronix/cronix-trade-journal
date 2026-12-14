import { describe, expect, it } from "vitest";
import { affordability } from "@/lib/backtest-sizing";

describe("affordability", () => {
  it("NQ with 10.000 $ at 20x cannot fund one contract; the micro fits", () => {
    const a = affordability("NQ", 10_000, 20, 18093.51);
    expect(a.ok).toBe(false);
    if (a.ok) return;
    expect(a.unitValue).toBeCloseTo(361870.2, 1);
    expect(a.neededCapital).toBe(18094);
    expect(a.neededLeverage).toBe(37);
    expect(a.micro?.code).toBe("MNQ");
    expect(a.micro?.unitValue).toBeCloseTo(36187.02, 1);
    expect(a.micro?.fits).toBe(true);
  });

  it("the same inputs with MNQ are affordable", () => {
    expect(affordability("MNQ", 10_000, 20, 18093.51)).toEqual({ ok: true });
  });

  it("ES with 10.000 $ at 20x cannot fund one contract; MES fits", () => {
    const a = affordability("ES", 10_000, 20, 5000);
    expect(a.ok).toBe(false);
    if (a.ok) return;
    expect(a.unitValue).toBe(250_000);
    expect(a.micro?.code).toBe("MES");
    expect(a.micro?.fits).toBe(true);
  });

  it("a micro that does not fit either is reported as not fitting", () => {
    const a = affordability("NQ", 1_000, 20, 18093.51);
    expect(a.ok).toBe(false);
    if (a.ok) return;
    expect(a.micro?.fits).toBe(false);
  });

  it("XAU with 10.000 $ at 20x is affordable (step 0.01)", () => {
    expect(affordability("XAU", 10_000, 20, 2000)).toEqual({ ok: true });
  });

  it("XAU without a micro: no micro offered", () => {
    const a = affordability("XAU", 50, 1, 2000);
    expect(a.ok).toBe(false);
    if (a.ok) return;
    expect(a.micro).toBeNull();
  });

  it("exactly enough capital is affordable", () => {
    // notional 1000 * 20 = 20000 = balance 1000 * leverage 20
    expect(affordability("NQ", 1_000, 20, 1000)).toEqual({ ok: true });
  });

  it("an unknown price cannot be judged and does not warn", () => {
    for (const price of [Number.NaN, 0, -1]) {
      expect(affordability("NQ", 10_000, 20, price)).toEqual({ ok: true });
    }
  });
});
