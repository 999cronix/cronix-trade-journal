import { describe, expect, it } from "vitest";
import { AXIS_TEXT_SIZE, chartStyle } from "@/components/backtest/chart-overlays";

describe("chart axis text (BT-48)", () => {
  it("pins time and price axis labels to at least 12px", () => {
    const style = chartStyle();
    expect(AXIS_TEXT_SIZE).toBeGreaterThanOrEqual(12);
    expect(style.xAxis.tickText.size).toBe(AXIS_TEXT_SIZE);
    expect(style.yAxis.tickText.size).toBe(AXIS_TEXT_SIZE);
  });
});
