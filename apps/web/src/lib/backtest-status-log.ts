/** Short history of the replay's status messages, so a fill or a gap note stays checkable (BT-09). */
export const STATUS_LOG_MAX = 8;

export interface StatusEntry {
  text: string;
  /** Wall-clock time the message appeared. */
  at: number;
}

/** Newest first; empty messages, the loading note and immediate repeats are not kept. */
export function pushStatus(log: StatusEntry[], text: string, at: number): StatusEntry[] {
  if (!text || text === "Lädt…" || log[0]?.text === text) return log;
  return [{ text, at }, ...log].slice(0, STATUS_LOG_MAX);
}
