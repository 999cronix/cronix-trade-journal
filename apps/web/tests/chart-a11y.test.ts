import { describe, expect, it } from "vitest";
import { chartDescription, chartLabel } from "@/components/backtest/chart-a11y";

describe("chartLabel", () => {
  it("names market and timeframe", () => {
    expect(chartLabel({ blind: false, market: "NQ", timeframe: "5m" })).toBe(
      "Kerzenchart NQ, Zeitrahmen 5m",
    );
  });
  it("marks a comparison chart", () => {
    expect(chartLabel({ blind: false, market: "ES", timeframe: "5m", extra: "Vergleich" })).toBe(
      "Kerzenchart ES, Zeitrahmen 5m, Vergleich",
    );
  });
  it("blind mode never names the market", () => {
    const label = chartLabel({ blind: true, market: "NQ", timeframe: "15m" });
    expect(label).toBe("Kerzenchart, Zeitrahmen 15m");
    expect(label).not.toContain("NQ");
  });
});

describe("chartDescription", () => {
  it("reads out the last price and the keys", () => {
    const text = chartDescription("21 345,5");
    expect(text).toContain("Letzter Kurs 21 345,5");
    expect(text).toContain("Pfeiltasten");
    expect(text).toContain("Esc");
  });
  it("has no price before data is loaded", () => {
    expect(chartDescription(null)).not.toContain("Letzter Kurs");
  });
});
