import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chartSummary } from "@/lib/chart-summary";

const money = (v: number) => `$${v}`;

describe("chartSummary", () => {
  it("names points, latest, lowest and highest", () => {
    expect(chartSummary("Cumulative P&L", [5, -2, 9, 4], money)).toBe(
      "Cumulative P&L: 4 points, latest $4, lowest $-2, highest $9.",
    );
  });
  it("leaves every amount out in privacy mode", () => {
    expect(chartSummary("Daily net P&L", [500, -200], null)).toBe(
      "Daily net P&L: 2 points. Amounts hidden.",
    );
  });
  it("says when there is nothing", () => {
    expect(chartSummary("Daily net P&L", [], money)).toBe("Daily net P&L: no data.");
  });
});

describe("chart and print styling", () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  it.each([
    "equity-area",
    "daily-bars",
    "calendar-daily-chart",
    "rolling-trade-chart",
    "trade-scatter",
  ])("%s draws a dashed zero line", (name) => {
    expect(source(`components/charts/${name}.tsx`)).toMatch(
      /<ReferenceLine[^>]*y=\{0\}[^>]*strokeDasharray="2 3"/,
    );
  });
  it("print hides the navigation", () => {
    const css = source("app/globals.css");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toMatch(
      /\.journal-desktop-sidebar,\s*\.journal-mobile-header\s*\{\s*display: none !important;/,
    );
  });
});
