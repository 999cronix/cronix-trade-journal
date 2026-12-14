"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** Undo is offered for 8 seconds, then the banner goes away (HIG: undo instead of a confirm dialog). */
export const UNDO_WINDOW_MS = 8000;

/**
 * Announces a finished action politely and offers "Undo". Render it with a `key` that changes per
 * action so the 8-second timer restarts.
 */
export function UndoBanner({
  message,
  onUndo,
  onExpire,
}: {
  message: string;
  onUndo: () => void;
  onExpire: () => void;
}) {
  // The latest callback is read through a ref so a parent re-render never restarts the timer.
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => expire.current(), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[var(--z-toast)] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-lg border bg-popover px-4 py-3 text-body text-popover-foreground"
    >
      <span className="min-w-0">{message}</span>
      <Button type="button" variant="outline" size="sm" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}
