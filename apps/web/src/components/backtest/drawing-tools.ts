// Drawing tools of the replay chart, grouped like TradingView's left toolbar. Every drawing
// keeps its whole look in `extendData` (so it survives save/restore and undo); built-in
// klinecharts overlays get matching `styles` derived from it.

export type Dash = "solid" | "dashed" | "dotted";
export type Extend = "none" | "right" | "left" | "both";
export interface DrawStyle {
  color: string;
  width: number;
  dash: Dash;
  text?: string;
  textSize: number;
  extend?: Extend;
}

export interface ToolDef {
  id: string;
  label: string;
  /** klinecharts overlay name */
  overlay: string;
  /** look the tool starts with on top of the default style */
  preset?: Partial<DrawStyle>;
}
export interface ToolGroup {
  id: string;
  label: string;
  tools: ToolDef[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "lines",
    label: "Linien",
    tools: [
      { id: "trend", label: "Trendlinie", overlay: "trendline" },
      { id: "ray", label: "Strahl", overlay: "trendline", preset: { extend: "right" } },
      {
        id: "extended",
        label: "Verlängerte Linie",
        overlay: "trendline",
        preset: { extend: "both" },
      },
      { id: "hline", label: "Horizontale Linie", overlay: "hline" },
      { id: "hray", label: "Horizontaler Strahl", overlay: "hray" },
      { id: "vline", label: "Vertikale Linie", overlay: "vline" },
    ],
  },
  {
    id: "fib",
    label: "Kanal & Fibonacci",
    tools: [
      { id: "channel", label: "Paralleler Kanal", overlay: "parallelStraightLine" },
      { id: "fib", label: "Fib Retracement", overlay: "fib" },
    ],
  },
  {
    id: "shapes",
    label: "Formen",
    tools: [
      { id: "rect", label: "Rechteck", overlay: "rect" },
      { id: "arrow", label: "Pfeil", overlay: "arrow" },
    ],
  },
  {
    id: "text",
    label: "Text",
    tools: [{ id: "text", label: "Text", overlay: "textNote" }],
  },
  {
    id: "measure",
    label: "Messen",
    tools: [
      { id: "priceRange", label: "Preisbereich", overlay: "priceRange" },
      { id: "dateRange", label: "Datumsbereich", overlay: "dateRange" },
      { id: "datePriceRange", label: "Datum & Preis", overlay: "datePriceRange" },
    ],
  },
];

export const DEFAULT_STYLE: DrawStyle = { color: "#b7bccc", width: 1, dash: "solid", textSize: 12 };

/** Overlays whose settings dialog offers a Text tab / an Extend option. */
export const CAN_TEXT = new Set([
  "trendline",
  "hline",
  "hray",
  "vline",
  "rect",
  "textNote",
  "arrow",
]);
export const CAN_EXTEND = new Set(["trendline"]);
/**
 * Filled areas: their whole surface is grabbable, so they sit on a fixed layer below every
 * other drawing. A line inside one is then hit first and stays selectable by hover and click.
 */
export const AREA_OVERLAYS = new Set(["rect", "priceRange", "dateRange", "datePriceRange"]);
/** Measurements colour themselves by direction. */
export const SELF_COLORED = new Set(["priceRange", "dateRange", "datePriceRange"]);

export const dashPattern = (dash: Dash | undefined, width = 1) =>
  dash === "dashed" ? [6 + width * 2, 4] : dash === "dotted" ? [width, 3] : [];

/** Style of a stored drawing, older saves (color/width only, or nothing) included. */
export const styleOf = (extendData: unknown): DrawStyle => ({
  ...DEFAULT_STYLE,
  ...((extendData ?? {}) as Partial<DrawStyle>),
});

/** klinecharts `styles` for built-in overlays (the parallel channel). */
export const builtInStyles = (s: DrawStyle) => ({
  line: {
    color: s.color,
    size: s.width,
    style: (s.dash === "solid" ? "solid" : "dashed") as "solid" | "dashed",
    dashedValue: dashPattern(s.dash, s.width),
  },
});

export const toolById = (id: string) =>
  TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.id === id);
