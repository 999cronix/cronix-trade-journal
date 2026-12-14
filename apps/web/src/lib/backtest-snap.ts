// Shift while drawing a line: the end point snaps to the nearest multiple of 45° around the start
// point (horizontal, vertical or diagonal), measured in pixels, like TradingView.

export type Px = { x: number; y: number };

/** `end` moved onto the nearest 45° direction from `start` (the cursor projected onto it). */
export function snapAngle(start: Px, end: Px): Px {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { ...end };
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const r = dx * c + dy * s;
  // exact zeros on the axes, so a horizontal line keeps one price and a vertical one one time
  const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  return { x: start.x + clean(r * c), y: start.y + clean(r * s) };
}
