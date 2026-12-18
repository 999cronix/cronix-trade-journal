// Text alternative for the canvas charts (A11Y-02). Blind mode must not leak the market.

/** Accessible name of a chart: market (not in blind mode) and timeframe. */
export function chartLabel(o: {
  blind: boolean;
  market: string;
  timeframe: string;
  extra?: string;
}) {
  const parts = [o.blind ? "Kerzenchart" : `Kerzenchart ${o.market}`, `Zeitrahmen ${o.timeframe}`];
  if (o.extra) parts.push(o.extra);
  return parts.join(", ");
}

/** Short description: current price (once loaded) and how to operate the replay by keyboard. */
export function chartDescription(price: string | null) {
  return [
    price ? `Letzter Kurs ${price}.` : "",
    "Tasten: Pfeiltasten rechts und links bewegen den Replay um eine Kerze, Leertaste startet",
    "und pausiert, Esc bricht Zeichnen ab. Alle Kürzel stehen im Tastatur-Menü der Werkzeugleiste.",
  ]
    .filter(Boolean)
    .join(" ");
}
