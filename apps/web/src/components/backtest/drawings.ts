// Chart drawings live in localStorage, one key per backtest session. They are wiped on every
// day change, and keys of deleted sessions (or the old per-date trainer) are purged.
const PREFIX = "trainer:draw:";

export const drawingsKey = (sessionId: string) => `${PREFIX}${sessionId}`;

export function removeDrawings(sessionId: string) {
  try {
    localStorage.removeItem(drawingsKey(sessionId));
  } catch {
    /* storage optional */
  }
}

/** Drop every stored drawing set whose session no longer exists. */
export function purgeDrawings(sessionIds: string[]) {
  try {
    const keep = new Set(sessionIds.map(drawingsKey));
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX) && !keep.has(key)) localStorage.removeItem(key);
  } catch {
    /* storage optional */
  }
}

/** Saves a session's drawings; false when the browser storage is full or blocked. */
export function storeDrawings(key: string, json: string): boolean {
  try {
    if (json !== "[]") localStorage.setItem(key, json);
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
