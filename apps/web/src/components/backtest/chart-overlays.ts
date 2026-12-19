"use client";
// klinecharts theme + custom overlays/indicators for the backtest replay chart.
// Colours come from the journal's design tokens so the chart follows light/dark mode.
import type { Chart } from "klinecharts";
import type { Bar } from "@/lib/trainer-bars";
import type { Level } from "@/lib/trainer-levels";
import { FIB_DEFAULT } from "@/lib/backtest-practice";
import { sessionRanges } from "@/lib/trainer-sessions";
import { dashPattern, styleOf, type DrawStyle } from "./drawing-tools";

export const C_LINE = "#b7bccc"; // default drawing colour
// kill klinecharts' default label chrome (blue fill + border) on plain text figures
const BARE_TEXT = {
  backgroundColor: "transparent",
  borderColor: "transparent",
  borderSize: 0,
  paddingLeft: 0,
  paddingRight: 0,
  paddingTop: 0,
  paddingBottom: 0,
} as const;
const token = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Token colours used inside canvas figures; refreshed on every theme switch. */
const palette = {
  profit: "#0ca30c",
  loss: "#d03b3b",
  brand: "#1197e2",
  text: "#9c9ca6",
};
function refreshPalette() {
  palette.profit = token("--profit-fill", palette.profit);
  palette.loss = token("--loss", palette.loss);
  palette.brand = token("--brand", palette.brand);
  palette.text = token("--muted-foreground", palette.text);
}

/** The replay chart keeps one TradingView-like navy look in light and dark mode. */
export const CHART = {
  bg: "#121724",
  up: "#f0ebeb",
  down: "#596aa2",
  border: "#0b0909",
  wick: "#9698a0",
  grid: "#171d2c",
  axis: "#232a3b",
  ink: "#9698a0",
} as const;

/** Smallest text the app allows; klinecharts' own default is 12 too, pinned against a change. */
export const AXIS_TEXT_SIZE = 12;

export function chartStyle() {
  const { up, down, border, wick, grid, axis, ink } = CHART;
  return {
    grid: { horizontal: { color: grid }, vertical: { color: grid } },
    candle: {
      bar: {
        upColor: up,
        downColor: down,
        noChangeColor: ink,
        upBorderColor: border,
        downBorderColor: border,
        noChangeBorderColor: border,
        upWickColor: wick,
        downWickColor: wick,
        noChangeWickColor: wick,
      },
      priceMark: {
        high: { color: ink },
        low: { color: ink },
        last: {
          upColor: "#d9d4d4",
          downColor: down,
          noChangeColor: ink,
          text: { color: "#0b0e17" },
        },
      },
    },
    xAxis: { axisLine: { color: axis }, tickText: { color: ink, size: AXIS_TEXT_SIZE } },
    yAxis: { axisLine: { color: axis }, tickText: { color: ink, size: AXIS_TEXT_SIZE } },
    separator: { color: axis },
  };
}
export function applyChartTheme(chart: Chart | null | undefined) {
  refreshPalette();
  if (!chart) return;
  chart.setStyles("dark");
  chart.setStyles(chartStyle());
}

export const hexToRgba = (hex: string, a: number) => {
  const h = hex.startsWith("#") ? hex.slice(1) : "b7bccc";
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

// TradingView-style Long/Short position box: profit zone + stop zone around the
// entry line. Draggable points: SL, TP and the entry (only while the order rests).
// A pending (not yet filled) order draws faded with its order label.
// A further take-profit (TP2, TP3) of the open position or order: a line over the box's width
// with its share and money, draggable on its own; a filled one is shown as done.
let targetRegistered = false;
export function registerTargetLine(kc: typeof import("klinecharts")) {
  if (targetRegistered) return;
  targetRegistered = true;
  kc.registerOverlay({
    name: "targetLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    createPointFigures: ({ coordinates, bounding, chart, overlay }: any) => {
      const c = coordinates[0];
      if (!c) return [];
      const x = overlay.extendData ?? {};
      const bar = chart?.getBarSpace?.()?.bar || 8;
      const x2 = Math.min(c.x + (x.candles ?? 14) * bar, bounding.width - 12);
      const color = x.filled ? palette.text : palette.profit;
      const text: string = x.label ?? "";
      const cw = text.length * 12 * 0.58 + 16;
      return [
        {
          type: "line",
          attrs: {
            coordinates: [
              { x: c.x, y: c.y },
              { x: x2, y: c.y },
            ],
          },
          styles: {
            color,
            size: 1,
            style: x.pending || x.filled ? "dashed" : "solid",
            dashedValue: [4, 3],
          },
        },
        {
          type: "rect",
          attrs: { x: (c.x + x2) / 2 - cw / 2, y: c.y - 21, width: cw, height: 18 },
          styles: {
            style: "fill",
            color: hexToRgba(color, x.filled ? 0.5 : (x.alpha ?? 0.9)),
            borderRadius: 3,
          },
        },
        {
          type: "text",
          attrs: { x: (c.x + x2) / 2, y: c.y - 12, text, align: "center", baseline: "middle" },
          styles: { ...BARE_TEXT, color: "#ffffff", size: 12, weight: "bold" },
        },
      ];
    },
  });
}

let posBoxRegistered = false;
export function registerPositionBox(kc: typeof import("klinecharts")) {
  if (posBoxRegistered) return;
  posBoxRegistered = true;
  kc.registerOverlay({
    name: "positionBox",
    totalStep: 4, // SL, TP and the entry are all draggable points
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    createPointFigures: ({ coordinates, bounding, yAxis, chart, overlay }: any) => {
      if (coordinates.length < 2 || !yAxis) return [];
      const x = overlay.extendData ?? {};
      if (x.entry == null) return [];
      // the 3rd point is the entry handle; while it is dragged, labels follow it live
      const entry: number = overlay.points?.[2]?.value ?? x.entry;
      const [slC, tpC] = coordinates;
      const entryY = yAxis.convertToPixel(entry);
      const slV = overlay.points?.[0]?.value ?? 0;
      const tpV = overlay.points?.[1]?.value ?? 0;
      const bar = chart?.getBarSpace?.()?.bar || 8;
      const pending: string | undefined = x.pending;
      const alpha = pending ? 0.5 : 1;
      const { profit, loss, brand, text } = palette;
      const money = (v: number) =>
        x.hideMoney
          ? "••••"
          : `${v < 0 ? "−" : "+"}$${Math.abs(v).toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;
      const atBE = Math.abs(slV - entry) < entry * 1e-5;

      // geometry — the box starts on the entry candle and spans `candles` bars
      const x1 = slC.x;
      const x2 = Math.min(x1 + (x.candles ?? 14) * bar, bounding.width - 12);
      const w = Math.max(24, x2 - x1);
      const cx = x1 + w / 2;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const zone = (yA: number, yB: number, color: string): any => ({
        type: "rect",
        attrs: { x: x1, y: Math.min(yA, yB), width: w, height: Math.max(1, Math.abs(yB - yA)) },
        styles: { style: "fill", color: hexToRgba(color, 0.2 * alpha) },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const line = (y: number, color: string, dashed = false): any => ({
        type: "line",
        attrs: {
          coordinates: [
            { x: x1, y },
            { x: x2, y },
          ],
        },
        styles: {
          color: hexToRgba(color, alpha),
          size: 1,
          style: dashed ? "dashed" : "solid",
          dashedValue: [4, 3],
        },
      });
      // solid TradingView-style label, centred on the box; `side` puts it above/below `y`
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const label = (y: number, textValue: string, color: string, side: -1 | 0 | 1): any[] => {
        const size = 12;
        const cw = textValue.length * size * 0.58 + 16;
        const h = size + 9;
        const top = side === 0 ? y - h / 2 : side < 0 ? y - h - 3 : y + 3;
        return [
          {
            type: "rect",
            attrs: { x: cx - cw / 2, y: top, width: cw, height: h },
            styles: { style: "fill", color: hexToRgba(color, pending ? 0.75 : 1), borderRadius: 3 },
          },
          {
            type: "text",
            attrs: { x: cx, y: top + h / 2, text: textValue, align: "center", baseline: "middle" },
            styles: { ...BARE_TEXT, color: "#ffffff", size, weight: "bold" },
          },
        ];
      };

      const pct = (v: number) => `${((v / entry) * 100).toFixed(2)}%`;
      const pts = (v: number) => Math.abs(v).toFixed(2);
      const risk$ = x.riskUsd ?? 0;
      const reward$ = x.rewardUsd ?? 0;
      const open$ = x.openUsd ?? 0;
      const rr = x.rr ?? 0;
      const qty = x.contracts ?? 0;
      const tpAbove = tpC.y < entryY;
      // word + arrow, so the direction does not rest on the colour alone
      const arrow = x.dir === "LONG" ? "▲" : "▼";
      const centre = pending
        ? `${arrow} ${pending} · ${qty}× · R:R ${rr >= 0.1 ? rr.toFixed(2) : "–"}`
        : `${arrow} ${x.dir === "LONG" ? "Long" : "Short"} · Offen ${money(open$)} · ${qty}× · R:R ${rr >= 0.1 ? rr.toFixed(2) : "–"}`;
      const centreColor = pending ? brand : open$ > 0 ? profit : open$ < 0 ? loss : text;

      return [
        zone(entryY, tpC.y, profit),
        zone(entryY, slC.y, loss),
        line(tpC.y, profit),
        line(slC.y, loss),
        line(entryY, pending ? brand : text, !!pending),
        ...label(
          tpC.y,
          // a ladder's TP1 reads like its TP2/TP3 lines
          x.tpName && x.tpName !== "Ziel"
            ? `${x.tpName} · ${rr.toFixed(1)}R · ${money(reward$)}`
            : `Ziel ${tpV.toFixed(2)} (${pct(tpV - entry)}) ${pts(tpV - entry)} · ${money(reward$)}`,
          profit,
          tpAbove ? -1 : 1,
        ),
        ...label(
          slC.y,
          atBE
            ? `Stop ${slV.toFixed(2)} · Break-even`
            : `Stop ${slV.toFixed(2)} (${pct(slV - entry)}) ${pts(slV - entry)} · ${money(-risk$)}`,
          loss,
          tpAbove ? 1 : -1,
        ),
        ...label(entryY, centre, centreColor, 0),
      ];
    },
  });
}

// ── user drawings ─────────────────────────────────────────────────────
// Every drawing reads its look from extendData (see drawing-tools.ts), so colour, width,
// dash, text and extension are the same for all tools and survive save/restore and undo.

// shared drawing palette (colour row of the selection bar and the settings dialog)
export const DRAW_COLORS = [
  "#b7bccc",
  "#e8e6dd",
  "#f59e0b",
  "#22c55e",
  "#ef4444",
  "#60a5fa",
  "#c084fc",
];

type XY = { x: number; y: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fig = any;

const lineStyle = (s: DrawStyle) => ({
  color: s.color,
  size: s.width,
  style: s.dash === "solid" ? "solid" : "dashed",
  dashedValue: dashPattern(s.dash, s.width),
});
const line = (a: XY, b: XY, s: DrawStyle): Fig => ({
  type: "line",
  attrs: { coordinates: [a, b] },
  styles: lineStyle(s),
});
const label = (
  x: number,
  y: number,
  text: string,
  s: DrawStyle,
  align = "left",
  baseline = "bottom",
): Fig => ({
  type: "text",
  attrs: { x, y, text, align, baseline },
  styles: { ...BARE_TEXT, color: s.color, size: s.textSize, weight: "bold" },
});

/** Where the line a→b leaves the pane when extended past b (far enough; the canvas clips). */
const beyond = (a: XY, b: XY, span: number): XY => {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const k = span / len;
  return { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k };
};

function trendFigures(a: XY, b: XY, s: DrawStyle, span: number): Fig[] {
  const ext = s.extend ?? "none";
  const from = ext === "left" || ext === "both" ? beyond(b, a, span) : a;
  const to = ext === "right" || ext === "both" ? beyond(a, b, span) : b;
  const txt = (s.text ?? "").trim();
  if (!txt) return [line(from, to, s)];
  // label centred on the a–b segment, the line broken around it (like TradingView)
  const mx = (a.x + b.x) / 2,
    my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len,
    uy = (b.y - a.y) / len;
  const half = (txt.length * s.textSize * 0.6) / 2 + 7;
  return [
    line(from, { x: mx - ux * half, y: my - uy * half }, s),
    line({ x: mx + ux * half, y: my + uy * half }, to, s),
    label(mx, my, txt, s, "center", "middle"),
  ];
}

// Fibonacci with only the levels Felix uses; the set is switchable (WB-36, default below).
let fibLevels: number[] = [...FIB_DEFAULT];
export const setFibLevels = (levels: number[]) => {
  fibLevels = levels;
};

/** Price / date / date-and-price measurement: tinted box, arrows and a TradingView-style label. */
function measureFigures(
  kind: "price" | "date" | "both",
  a: XY,
  b: XY,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  points: any[],
): Fig[] {
  const [p0, p1] = points;
  const diff = (p1?.value ?? 0) - (p0?.value ?? 0);
  const up = kind === "date" ? (p1?.timestamp ?? 0) >= (p0?.timestamp ?? 0) : diff >= 0;
  const col = up ? "#2962ff" : "#f23645";
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    w = Math.max(1, Math.abs(a.x - b.x)),
    h = Math.max(1, Math.abs(a.y - b.y));
  const figs: Fig[] = [
    {
      type: "rect",
      attrs: { x, y, width: w, height: h },
      styles: { style: "fill", color: hexToRgba(col, 0.18) },
      ignoreEvent: true,
    },
    {
      type: "rect",
      attrs: { x, y, width: w, height: h },
      styles: { style: "stroke", borderColor: "rgba(0,0,0,0)", borderSize: 8 },
    },
  ];
  const arrowStyle = { color: col, size: 1 };
  const head = (tip: XY, dx: number, dy: number): Fig => ({
    type: "polygon",
    attrs: {
      coordinates: [
        tip,
        { x: tip.x - dx * 5 - dy * 4, y: tip.y - dy * 5 + dx * 4 },
        { x: tip.x - dx * 5 + dy * 4, y: tip.y - dy * 5 - dx * 4 },
      ],
    },
    styles: { style: "fill", color: col },
  });
  if (kind !== "date") {
    const mx = (a.x + b.x) / 2;
    figs.push({
      type: "line",
      attrs: {
        coordinates: [
          { x: mx, y: a.y },
          { x: mx, y: b.y },
        ],
      },
      styles: arrowStyle,
    });
    figs.push(head({ x: mx, y: b.y }, 0, Math.sign(b.y - a.y) || 1));
  }
  if (kind !== "price") {
    const my = (a.y + b.y) / 2;
    figs.push({
      type: "line",
      attrs: {
        coordinates: [
          { x: a.x, y: my },
          { x: b.x, y: my },
        ],
      },
      styles: arrowStyle,
    });
    figs.push(head({ x: b.x, y: my }, Math.sign(b.x - a.x) || 1, 0));
  }
  const lines: string[] = [];
  if (kind !== "date") {
    const pct = p0?.value ? (diff / p0.value) * 100 : 0;
    lines.push(
      `${diff >= 0 ? "" : "−"}${Math.abs(diff).toFixed(2)} (${pct >= 0 ? "" : "−"}${Math.abs(pct).toFixed(2)}%)`,
    );
  }
  if (kind !== "price") {
    const bars = Math.abs((p1?.dataIndex ?? 0) - (p0?.dataIndex ?? 0));
    const mins = Math.round(Math.abs((p1?.timestamp ?? 0) - (p0?.timestamp ?? 0)) / 60_000);
    const dur =
      mins >= 1440
        ? `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h`
        : mins >= 60
          ? `${Math.floor(mins / 60)}h ${mins % 60}m`
          : `${mins}m`;
    lines.push(`${bars} Kerzen, ${dur}`);
  }
  figs.push({
    type: "text",
    attrs: {
      x: x + w / 2,
      y: up ? y - 6 : y + h + 6,
      text: lines.join("  ·  "),
      align: "center",
      baseline: up ? "bottom" : "top",
    },
    styles: {
      color: "#ffffff",
      size: 12,
      backgroundColor: col,
      borderRadius: 3,
      paddingLeft: 6,
      paddingRight: 6,
      paddingTop: 3,
      paddingBottom: 3,
      borderSize: 0,
    },
    ignoreEvent: true,
  });
  return figs;
}

let drawingsRegistered = false;
/** All user drawing overlays of the replay chart. */
export function registerDrawings(kc: typeof import("klinecharts")) {
  if (drawingsRegistered) return;
  drawingsRegistered = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const two = (
    name: string,
    figures: (a: XY, b: XY, s: DrawStyle, ctx: any) => Fig[],
    extra = {},
  ) =>
    kc.registerOverlay({
      name,
      totalStep: 3,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: false,
      needDefaultYAxisFigure: false,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      createPointFigures: (ctx: any) =>
        ctx.coordinates.length < 2
          ? []
          : figures(ctx.coordinates[0], ctx.coordinates[1], styleOf(ctx.overlay.extendData), ctx),
      ...extra,
    });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const one = (name: string, figures: (a: XY, s: DrawStyle, ctx: any) => Fig[], extra = {}) =>
    kc.registerOverlay({
      name,
      totalStep: 2,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: false,
      needDefaultYAxisFigure: false,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      createPointFigures: (ctx: any) =>
        ctx.coordinates.length < 1
          ? []
          : figures(ctx.coordinates[0], styleOf(ctx.overlay.extendData), ctx),
      ...extra,
    });

  two("trendline", (a, b, s, { bounding }) =>
    trendFigures(a, b, s, bounding.width + bounding.height),
  );

  two("arrow", (a, b, s) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len,
      uy = (b.y - a.y) / len;
    const size = 7 + s.width * 2;
    const figs: Fig[] = [
      line(a, { x: b.x - ux * size * 0.8, y: b.y - uy * size * 0.8 }, s),
      {
        type: "polygon",
        attrs: {
          coordinates: [
            b,
            { x: b.x - ux * size - uy * size * 0.55, y: b.y - uy * size + ux * size * 0.55 },
            { x: b.x - ux * size + uy * size * 0.55, y: b.y - uy * size - ux * size * 0.55 },
          ],
        },
        styles: { style: "fill", color: s.color },
      },
    ];
    if (s.text?.trim()) figs.push(label(a.x, a.y - 4, s.text.trim(), s, "center", "bottom"));
    return figs;
  });

  one(
    "hline",
    (a, s, { bounding }) => [
      line({ x: 0, y: a.y }, { x: bounding.width, y: a.y }, s),
      ...(s.text?.trim() ? [label(bounding.width - 8, a.y - 3, s.text.trim(), s, "right")] : []),
    ],
    { needDefaultYAxisFigure: true },
  );
  one(
    "hray",
    (a, s, { bounding }) => [
      line(a, { x: bounding.width, y: a.y }, s),
      ...(s.text?.trim() ? [label(a.x + 6, a.y - 3, s.text.trim(), s)] : []),
    ],
    { needDefaultYAxisFigure: true },
  );
  one(
    "vline",
    (a, s, { bounding }) => [
      line({ x: a.x, y: 0 }, { x: a.x, y: bounding.height }, s),
      ...(s.text?.trim() ? [label(a.x + 5, 14, s.text.trim(), s, "left", "top")] : []),
    ],
    { needDefaultXAxisFigure: true },
  );
  one("textNote", (a, s) => [
    {
      type: "text",
      attrs: { x: a.x, y: a.y, text: s.text?.trim() || "Text", align: "left", baseline: "middle" },
      styles: { ...BARE_TEXT, color: s.color, size: s.textSize, weight: "bold" },
    },
  ]);

  two(
    "fib",
    (a, b, s, { bounding, overlay }) => {
      const p0 = overlay.points?.[0]?.value ?? 0;
      const p1 = overlay.points?.[1]?.value ?? 0;
      const figs: Fig[] = [];
      for (const lv of fibLevels) {
        // 0 at the 2nd click, 1 at the 1st — retracement measured back from the move
        const y = a.y + (b.y - a.y) * (1 - lv);
        const price = p0 + (p1 - p0) * (1 - lv);
        const edge = lv === 0 || lv === 1;
        figs.push({
          type: "line",
          attrs: {
            coordinates: [
              { x: 0, y },
              { x: bounding.width, y },
            ],
          },
          styles: {
            color: hexToRgba(s.color, edge ? 0.75 : 0.4),
            size: s.width,
            style: edge ? "solid" : "dashed",
          },
        });
        figs.push({
          type: "text",
          attrs: {
            x: bounding.width - 4,
            y,
            text: `${lv}  ${price.toFixed(2)}`,
            align: "right",
            baseline: "bottom",
          },
          styles: { ...BARE_TEXT, color: s.color, size: 12 },
        });
      }
      return figs;
    },
    { needDefaultYAxisFigure: true },
  );

  // klinecharts v10 has no built-in rectangle — a 2-point filled box.
  two("rect", (a, b, s) => {
    const x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y),
      width = Math.abs(a.x - b.x),
      height = Math.abs(a.y - b.y);
    const figs: Fig[] = [
      // the filled box, click-through so drawings behind stay selectable
      {
        type: "rect",
        attrs: { x, y, width, height },
        styles: { style: "fill", color: hexToRgba(s.color, 0.2) },
        ignoreEvent: true,
      },
      // invisible grab frame so the rect can still be selected / moved
      {
        type: "rect",
        attrs: { x, y, width, height },
        styles: { style: "stroke", borderColor: "rgba(0,0,0,0)", borderSize: 8 },
      },
    ];
    if (s.text?.trim())
      figs.push({
        type: "text",
        attrs: { x: x + 5, y: y + 4, text: s.text.trim(), align: "left", baseline: "top" },
        styles: {
          ...BARE_TEXT,
          color: "#000000",
          size: Math.max(12, s.textSize - 1),
          weight: "bold",
        },
      });
    return figs;
  });

  for (const [name, kind] of [
    ["priceRange", "price"],
    ["dateRange", "date"],
    ["datePriceRange", "both"],
  ] as const)
    two(name, (a, b, _s, { overlay }) => measureFigures(kind, a, b, overlay.points ?? []));
}

// user drawings we persist per replay scenario — everything except our own markers
export const INTERNAL_OVERLAYS = new Set(["priceLine", "positionBox", "targetLine"]);

// ── HTF context levels (PDH/PDL, PWH/PWL, …) as a candle-pane indicator ──
// The component recomputes `htfLevels` on every replay step and toggle change.
let htfLevels: Level[] = [];
export const setHtfLevels = (levels: Level[]) => {
  htfLevels = levels;
};
let levelsRegistered = false;
export function registerLevels(kc: typeof import("klinecharts")) {
  if (levelsRegistered) return;
  levelsRegistered = true;
  kc.registerIndicator({
    name: "LEVELS",
    shortName: "Level",
    calc: () => [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    draw: ({ ctx, bounding, yAxis }: any) => {
      ctx.save();
      ctx.font = "12px -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      for (const lv of htfLevels) {
        const y = yAxis.convertToPixel(lv.price);
        if (!(y > 0 && y < bounding.height)) continue;
        ctx.strokeStyle = "rgba(183,188,204,0.45)";
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(bounding.width, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#b7bccc";
        ctx.fillText(`${lv.label} ${lv.price.toFixed(2)}`, bounding.width - 4, y - 1);
      }
      ctx.restore();
      return true;
    },
  });
}

// Sessions (Asia / London / NY): each session's high and low as a coloured line over its
// own span, named at the right end. Only the bars on the chart count, so replay never peeks.
let sessionsRegistered = false;
export function registerSessions(kc: typeof import("klinecharts")) {
  if (sessionsRegistered) return;
  sessionsRegistered = true;
  kc.registerIndicator({
    name: "SESSIONS",
    shortName: "Sessions",
    calc: () => [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    draw: ({ ctx, chart, bounding, xAxis, yAxis }: any) => {
      const data = chart.getDataList() as Bar[];
      // intraday only: on 4h and above a session is one or two candles
      const [first, second] = data;
      if (!first || !second || second.timestamp - first.timestamp >= 4 * 3_600_000) return true;
      const { from, to } = chart.getVisibleRange();
      const start = Math.max(0, from - 300);
      ctx.save();
      ctx.font = "600 12px -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      for (const r of sessionRanges(data.slice(start, to))) {
        const x0 = xAxis.convertToPixel(start + r.startIdx);
        const x1 = xAxis.convertToPixel(start + r.endIdx);
        if (x1 < 0 || x0 > bounding.width) continue;
        ctx.strokeStyle = r.session.color;
        ctx.fillStyle = r.session.color;
        for (const [price, tag] of [
          [r.hi, "H"],
          [r.lo, "L"],
        ] as const) {
          const y = yAxis.convertToPixel(price);
          if (!(y > 0 && y < bounding.height)) continue;
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
          ctx.stroke();
          ctx.fillText(`${r.session.name} ${tag}`, x1 + 4, y);
        }
      }
      ctx.restore();
      return true;
    },
  });
}

// Volume Profile — a custom indicator drawn straight on the candle pane:
// horizontal volume-by-price bars over the visible range, POC highlighted.
let vpRegistered = false;
export function registerVP(kc: typeof import("klinecharts")) {
  if (vpRegistered) return;
  vpRegistered = true;
  kc.registerIndicator({
    name: "VP",
    shortName: "Vol Profile",
    calc: () => [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    draw: ({ ctx, chart, bounding, yAxis }: any) => {
      const data = chart.getDataList() as Bar[];
      const { from, to } = chart.getVisibleRange();
      const vis = data.slice(Math.max(0, from), to);
      if (vis.length < 2) return true;
      let lo = Infinity,
        hi = -Infinity;
      for (const b of vis) {
        if (b.low < lo) lo = b.low;
        if (b.high > hi) hi = b.high;
      }
      if (!(hi > lo)) return true;
      const N = 64,
        bh = (hi - lo) / N;
      const vol = new Array(N).fill(0);
      for (const b of vis) {
        const a = Math.max(0, Math.min(N - 1, Math.floor((b.low - lo) / bh)));
        const z = Math.max(0, Math.min(N - 1, Math.floor((b.high - lo) / bh)));
        const s = (b.volume ?? 0) / (z - a + 1);
        for (let i = a; i <= z; i++) vol[i] += s;
      }
      const mx = Math.max(...vol) || 1;
      const maxW = bounding.width * 0.26;
      ctx.save();
      for (let i = 0; i < N; i++) {
        const yA = yAxis.convertToPixel(lo + (i + 1) * bh);
        const yB = yAxis.convertToPixel(lo + i * bh);
        ctx.fillStyle = vol[i] === mx ? "rgba(245,158,11,0.5)" : "rgba(130,150,210,0.22)";
        ctx.fillRect(0, Math.min(yA, yB), (vol[i] / mx) * maxW, Math.max(1, Math.abs(yB - yA) - 1));
      }
      ctx.restore();
      return true;
    },
  });
}
