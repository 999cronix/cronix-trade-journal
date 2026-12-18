import { useMemo, useRef, useSyncExternalStore } from "react";

/**
 * A tiny signal for values that change on every replay step (clock, candles ahead, live price,
 * open result). They live in refs, so a step only calls `publish()`; the components that show
 * such a value read it again and re-render only when what they show has changed.
 */
export interface LiveStore {
  subscribe(listener: () => void): () => void;
  publish(): void;
}

export function createLiveStore(): LiveStore {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    publish() {
      for (const listener of [...listeners]) listener();
    },
  };
}

/** The current value of `read()`, re-read on every publish. `read` must return a primitive. */
export function useLiveValue<T extends string | number | boolean | null>(
  store: LiveStore,
  read: () => T,
): T {
  return useSyncExternalStore(store.subscribe, read, read);
}

/**
 * Handler functions whose identity never changes but which always call the newest closure.
 * With them a memoised child keeps its props across parent renders without ever running a
 * stale handler. The set of keys must stay the same between renders.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useStableHandlers<T extends Record<string, (...args: any[]) => any>>(
  handlers: T,
): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(() => {
    const stable: Record<string, unknown> = {};
    for (const key of Object.keys(handlers)) {
      stable[key] = (...args: unknown[]) => latest.current[key]!(...args);
    }
    return stable as T;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
