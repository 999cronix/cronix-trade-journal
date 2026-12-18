/**
 * Debounced saving of the replay head and timeframe (BT-05). `flush` sends the pending position
 * at once, so leaving the page or the tab loses nothing; failures are reported, not swallowed.
 */
export interface SavedCursor {
  cursorAt: number;
  timeframe: string;
}

export function createCursorSaver(options: {
  delayMs: number;
  save: (sessionId: string, cursor: SavedCursor) => Promise<unknown>;
  /** Called with the failure text, and with null after the next successful save. */
  onError: (message: string | null) => void;
}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { sessionId: string; cursor: SavedCursor } | null = null;
  let last: SavedCursor | null = null;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };
  const flush = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const job = pending;
    pending = null;
    if (!job) return;
    try {
      await options.save(job.sessionId, job.cursor);
      options.onError(null);
    } catch (error) {
      options.onError(error instanceof Error ? error.message : String(error));
    }
  };
  return {
    push(sessionId: string, cursor: SavedCursor) {
      last = cursor;
      pending = { sessionId, cursor };
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), options.delayMs);
    },
    flush,
    cancel,
    last: () => last,
  };
}
