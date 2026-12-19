import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CalendarPnl } from "@/components/calendar-pnl";
import { TooltipProvider } from "@/components/ui/tooltip";
import { heatToken } from "@/lib/heat";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/privacy", async (original) => ({
  ...(await original<typeof import("@/components/privacy")>()),
  usePrivacy: () => false,
  MonetaryValue: ({ children }: { children: unknown }) => children,
}));

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  return css.slice(start, css.indexOf("\n}", start));
};
const value = (body: string, name: string) =>
  body.match(new RegExp(`\\s${name}:\\s*(#[0-9a-f]{6});`))?.[1] ?? "";
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const NAMES = [
  "--heat-0",
  ...["profit", "loss"].flatMap((side) => [1, 2, 3, 4].map((n) => `--heat-${side}-${n}`)),
];
/** docs/plan/06-design-und-motion.md 13.1 and 13.2, in the order of NAMES. */
const SPEC = {
  ".dark": "17171c 112419 143120 173f28 184329 291517 38181b 471b1f 571e23",
  ":root": "f0f0f4 eaf6ed d7efe0 c2e6d0 adddc0 fceceb f9dad8 f5c6c3 f2b8b4",
};

describe.each(Object.entries(SPEC))("heat ramp %s", (selector, hexes) => {
  const body = block(selector);
  it("holds the nine specified values", () => {
    expect(NAMES.map((n) => value(body, n))).toEqual(hexes.split(" ").map((h) => `#${h}`));
  });
  it("keeps both text colours at 4.5:1 or better on every step", () => {
    for (const name of NAMES)
      for (const text of ["--text-1", "--text-2"])
        expect(contrast(value(body, name), value(body, text)), `${name} ${text}`).toBeGreaterThan(
          4.5,
        );
  });
});

describe("heatToken", () => {
  it("picks the step from the share of the largest day", () => {
    expect(heatToken(0, 100)).toBe("var(--heat-0)");
    expect(heatToken(25, 100)).toBe("var(--heat-profit-1)");
    expect(heatToken(26, 100)).toBe("var(--heat-profit-2)");
    expect(heatToken(-75, 100)).toBe("var(--heat-loss-3)");
    expect(heatToken(-100, 100)).toBe("var(--heat-loss-4)");
    expect(heatToken(5, 0)).toBe("var(--heat-profit-4)");
  });
});

describe("calendar cells", () => {
  it("uses the ramp and prints sign and trade count", () => {
    const day = (date: string, netPnl: number) => ({ date, netPnl, trades: 2 });
    const out = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(CalendarPnl, {
          calendar: {
            weeks: [
              {
                days: [
                  day("2026-03-02", 400),
                  day("2026-03-03", -100),
                  null,
                  null,
                  null,
                  null,
                  null,
                ],
                weekNetPnl: 300,
                weekTrades: 4,
              },
            ],
            tradingDays: 2,
            winningDays: 1,
            monthNetPnl: 300,
          } as never,
        }),
      ),
    );
    expect(out).toContain("background-color:var(--heat-profit-4)");
    expect(out).toContain("background-color:var(--heat-loss-1)");
    expect(out).not.toContain("color-mix");
    expect(out).toContain("+$400.00");
    expect(out).toMatch(/[−-]\$100\.00/);
    expect(out).toContain("2 trades");
  });
});
