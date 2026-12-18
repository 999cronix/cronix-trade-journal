// BT-89: drawings are stored per session. After jumping back in time a drawing that was made
// later (an anchor lies after the replay cursor) would show where price went — drop those.

interface StoredDrawing {
  points?: { timestamp?: number }[];
}

/** Removes every drawing with an anchor after `cursor`; returns the new JSON and the count. */
export function dropDrawingsAfter(json: string, cursor: number): { json: string; dropped: number } {
  const all = JSON.parse(json) as StoredDrawing[];
  const kept = all.filter(
    (d) => !d.points?.some((p) => p.timestamp != null && p.timestamp > cursor),
  );
  return kept.length === all.length
    ? { json, dropped: 0 }
    : { json: JSON.stringify(kept), dropped: all.length - kept.length };
}
