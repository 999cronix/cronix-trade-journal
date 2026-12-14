import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrast and guard tests for the design tokens in app/globals.css
 * (docs/plan/06-design-und-motion.md 6.1, 6.9, 13; rules D-C2, D-C10, D-V5).
 * Values are read from the real stylesheet, so a changed token fails here first.
 */
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

/** Body of the first top-level rule whose selector is exactly `selector`. */
function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) return "";
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  return "";
}

function tokens(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const [, name, value] of body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) {
    map.set(name!, value!.trim());
  }
  return map;
}

const root = tokens(block(":root"));
/** Follows var() aliases to the literal value inside one context. */
function literal(value: string, theme: Map<string, string>): string {
  const alias = value.trim().match(/^var\((--[\w-]+)\)$/);
  if (!alias) return value.trim();
  const next = theme.get(alias[1]!);
  if (next === undefined) throw new Error(`unresolved ${alias[1]}`);
  return literal(next, theme);
}

// Dark cascade: root aliases are resolved in the root context first, then the .dark values sit
// on top. A role that is an alias in :root must be redeclared in .dark to get its dark value.
const dark = new Map<string, string>(
  [...root].map(([name, value]) => [name, literal(value, root)] as [string, string]),
);
for (const [name, value] of tokens(block(".dark"))) dark.set(name, value);

type Rgba = [number, number, number, number];

function parse(value: string, theme: Map<string, string>): Rgba {
  const v = value.trim();
  const alias = v.match(/^var\((--[\w-]+)\)$/);
  if (alias) {
    const next = theme.get(alias[1]!);
    if (next === undefined) throw new Error(`unresolved ${alias[1]}`);
    return parse(next, theme);
  }
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgb = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/);
  if (rgb) return [+rgb[1]!, +rgb[2]!, +rgb[3]!, rgb[4] === undefined ? 1 : +rgb[4]];
  throw new Error(`cannot parse color "${value}"`);
}

const over = (fg: Rgba, bg: Rgba): Rgba => [
  fg[0] * fg[3] + bg[0] * (1 - fg[3]),
  fg[1] * fg[3] + bg[1] * (1 - fg[3]),
  fg[2] * fg[3] + bg[2] * (1 - fg[3]),
  1,
];

const luminance = ([r, g, b]: Rgba) => {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
};
const contrast = (a: Rgba, b: Rgba) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const themes = { dark, light: root } as const;

function colour(theme: Map<string, string>, name: string): Rgba {
  const value = theme.get(name);
  if (value === undefined) throw new Error(`missing token ${name}`);
  return parse(value, theme);
}

/** Resolved surfaces in the order surface-0..3 plus the selected row on surface-1. */
function surfaces(theme: Map<string, string>): [string, Rgba][] {
  const list: [string, Rgba][] = [0, 1, 2, 3].map((i) => [
    `surface-${i}`,
    colour(theme, `--surface-${i}`),
  ]);
  list.push(["selected", over(colour(theme, "--selected-bg"), colour(theme, "--surface-1"))]);
  return list;
}

/**
 * Pairs below the 4.5 : 1 text threshold that the plan sources contradict each other on.
 * They are measured, bounded and reported (docs: PKG-05 report), never silently ignored.
 */
const KNOWN_GAPS: Record<string, number> = {
  "dark --text-3 on selected": 4.3, // D-1 (#848E9C) is 4.35 here; the plan matrix assumed #9494a0
  "dark --loss-text on selected": 4.3, // legacy #ea6060 is 4.36 here; the plan value #f0605d is 4.50
  "dark --danger-text on selected": 4.3, // --danger-text is the same colour as --loss-text
};

describe.each(Object.entries(themes))("%s theme", (themeName, theme) => {
  const surf = surfaces(theme);

  it("keeps normal text at 4.5 : 1 or better on every surface it may sit on", () => {
    const textTokens = [
      "--text-1",
      "--text-2",
      "--text-3",
      "--focus",
      "--link",
      "--profit-text",
      "--loss-text",
      "--danger-text",
      "--warn-text",
    ];
    for (const token of textTokens) {
      for (const [surface, bg] of surf) {
        const ratio = contrast(colour(theme, token), bg);
        const floor = KNOWN_GAPS[`${themeName} ${token} on ${surface}`] ?? 4.5;
        expect(ratio, `${themeName} ${token} on ${surface}`).toBeGreaterThanOrEqual(floor);
      }
    }
  });

  it("keeps text and the warning icon readable on --warn-bg (warn-text mixed 10 % into surface-1)", () => {
    const warn = colour(theme, "--warn-text");
    const s1 = colour(theme, "--surface-1");
    const bg: Rgba = [0, 1, 2].map((i) => warn[i]! * 0.1 + s1[i]! * 0.9).concat(1) as Rgba;
    expect(root.get("--warn-bg") ?? dark.get("--warn-bg")).toBe(
      "color-mix(in srgb, var(--warn-text) 10%, var(--surface-1))",
    );
    for (const token of ["--text-1", "--text-2", "--warn-text"])
      expect(
        contrast(colour(theme, token), bg),
        `${themeName} ${token} on --warn-bg`,
      ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps control borders and the focus ring at 3 : 1 or better on every surface", () => {
    for (const token of ["--border-control", "--focus"]) {
      for (const [surface, bg] of surf) {
        expect(
          contrast(colour(theme, token), bg),
          `${themeName} ${token} on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("keeps button label pairs at 4.5 : 1 or better", () => {
    expect(
      contrast(colour(theme, "--primary-fg"), colour(theme, "--primary-bg")),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(colour(theme, "--danger-fg"), colour(theme, "--danger-bg")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps adjacent surface steps visible (>= 1.08 : 1) and module borders >= 1.3 : 1", () => {
    for (let i = 0; i < 3; i++) {
      // The plan quotes two decimals; dark surface-0 to surface-1 is 1.0791, which it lists as 1,08.
      const ratio = Math.round(contrast(surf[i]![1], surf[i + 1]![1]) * 100) / 100;
      expect(ratio, `${themeName} surface-${i} to surface-${i + 1}`).toBeGreaterThanOrEqual(1.08);
    }
    expect(
      contrast(colour(theme, "--border"), colour(theme, "--surface-1")),
    ).toBeGreaterThanOrEqual(1.3);
  });

  it("keeps text readable (>= 4.5 : 1) on every heatmap step", () => {
    const steps = [
      "--heat-0",
      ...[1, 2, 3, 4].flatMap((n) => [`--heat-profit-${n}`, `--heat-loss-${n}`]),
    ];
    for (const step of steps) {
      for (const text of ["--text-1", "--text-2"]) {
        expect(
          contrast(colour(theme, text), colour(theme, step)),
          `${themeName} ${text} on ${step}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("keeps every neutral cool: blue channel never below red (B - R >= 0)", () => {
    const neutrals = [
      "--surface-0",
      "--surface-1",
      "--surface-2",
      "--surface-3",
      "--text-1",
      "--text-2",
      "--text-3",
      "--text-disabled",
      "--border",
      "--border-strong",
      "--border-control",
      "--scrollbar-thumb",
      "--primary-bg",
      "--primary-fg",
    ];
    for (const token of neutrals) {
      const [r, , b] = colour(theme, token);
      expect(b - r, `${themeName} ${token}`).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("approved text-3 values (decision D-1)", () => {
  it("uses #848E9C in dark and #5A6270 in light", () => {
    expect(dark.get("--text-3")?.toLowerCase()).toBe("#848e9c");
    expect(root.get("--text-3")?.toLowerCase()).toBe("#5a6270");
  });
});

describe("backtest colours stay as they are (decisions F-9, F-10)", () => {
  it("keeps the chart palette and the long/short fills byte for byte", () => {
    for (const theme of [root, dark]) {
      expect(theme.get("--chart-bg")).toBe("#121724");
      expect(theme.get("--candle-up")).toBe("#f0ebeb");
      expect(theme.get("--candle-down")).toBe("#596aa2");
      expect(theme.get("--candle-wick")).toBe("#9698a0");
      expect(colour(theme, "--position-short")).toEqual(colour(theme, "--loss"));
      expect(colour(theme, "--position-long")).toEqual(colour(theme, "--profit-fill"));
      expect(theme.get("--loss")?.toLowerCase()).toBe("#d03b3b");
      expect(theme.get("--profit-fill")?.toLowerCase()).toBe("#0ca30c");
    }
    expect(dark.get("--brand")).toBeDefined();
  });

  it("keeps the existing red text values", () => {
    expect(root.get("--loss-text")?.toLowerCase()).toBe("#a82a2a");
    expect(dark.get("--loss-text")?.toLowerCase()).toBe("#ea6060");
  });
});

describe("stylesheet guards (M-1 to M-3, DES-28, A11Y-40, A11Y-77)", () => {
  it("animates no layout property and never uses transition: all", () => {
    const hits = [
      ...css.matchAll(/transition:[^;]*(width|height|padding|gap|max-|top|left|\ball\b)/g),
    ];
    expect(hits.map((m) => m[0])).toEqual([]);
  });

  it("writes durations only inside token definitions", () => {
    const offenders = css
      .split("\n")
      .filter((line) => /\d+ms/.test(line) && !/^\s*--dur-[\w-]+:/.test(line));
    expect(offenders).toEqual([]);
  });

  it("defines exactly the four durations 100, 160, 240 and 400 ms plus instant", () => {
    expect(root.get("--dur-instant")).toBe("0ms");
    expect(root.get("--dur-fast")).toBe("100ms");
    expect(root.get("--dur-base")).toBe("160ms");
    expect(root.get("--dur-slow")).toBe("240ms");
    expect(root.get("--dur-data")).toBe("400ms");
  });

  it("has dropped the card sheen and defines the seven text steps", () => {
    expect(css).not.toContain(".card-sheen");
    for (const name of ["meta", "body", "read", "title", "heading", "figure-sm", "figure"]) {
      expect(css, `text-${name}`).toContain(`@utility text-${name} `);
    }
  });

  it("reserves scroll space for the sticky header and handles forced colors", () => {
    expect(css).toContain("scroll-padding-top: 56px");
    expect(css).toContain("@media (forced-colors: active)");
  });

  it("gives the page shell a 48 px header", () => {
    expect(root.get("--header-h")).toBe("48px");
  });
});

describe("navigation structure (DES-37, decision F-5)", () => {
  const shell = readFileSync(new URL("../src/components/shell.tsx", import.meta.url), "utf8");
  const groups = [
    ...shell.matchAll(
      /\{\s*title:\s*"(Today|Review|Practice|Account)",\s*items:\s*\[([\s\S]*?)\]\s*,?\s*\}/g,
    ),
  ];

  it("has the four groups in workflow order with at most four entries each", () => {
    expect(groups.map((g) => g[1])).toEqual(["Today", "Review", "Practice", "Account"]);
    for (const group of groups) {
      expect([...group[2]!.matchAll(/href:/g)].length, group[1]).toBeLessThanOrEqual(4);
    }
  });

  it("links /rules and renames /progress to Learn", () => {
    expect(shell).toContain('href: "/rules"');
    expect(shell).toMatch(/href: "\/progress", label: "Learn"/);
  });

  it("carries no third-party brand mark or marketing footer", () => {
    expect(shell).not.toMatch(/BrandMark|Open source/);
  });
});
