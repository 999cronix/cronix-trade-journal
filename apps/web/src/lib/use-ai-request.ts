"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const THINKING_DELAY_MS = 200;
const LIMIT_PREFIX = "Claude Code limit reached";

/** Use in a component keyed by its filter snapshot so old results cannot cross scopes. */
export function useAiRequest() {
  const active = useRef(false);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      // leaving the page stops the AI run on the server
      controller.current?.abort();
    };
  }, []);
  // "Thinking…" only shows once an answer takes noticeably long
  useEffect(() => {
    if (!busy) return setThinking(false);
    const timer = setTimeout(() => setThinking(true), THINKING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  async function run<T>(request: (signal: AbortSignal) => Promise<T>, accept: (result: T) => void) {
    if (pending.current || !active.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    const own = new AbortController();
    controller.current = own;
    try {
      const result = await request(own.signal);
      if (active.current) accept(result);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : "AI request failed");
    } finally {
      pending.current = false;
      controller.current = null;
      if (active.current) setBusy(false);
    }
  }
  return {
    run,
    busy,
    thinking,
    error,
    /** the CLI hit its session or weekly limit: offer "try again later", not "retry" */
    limited: error?.startsWith(LIMIT_PREFIX) ?? false,
    cancel: () => controller.current?.abort(),
    dismiss: () => setError(null),
  };
}

export interface AiScope {
  label: string;
  timeZone: string;
}
