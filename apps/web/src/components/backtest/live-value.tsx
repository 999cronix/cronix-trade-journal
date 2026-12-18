"use client";
import type { ReactNode } from "react";
import { useLiveValue, type LiveStore } from "@/hooks/use-live-store";

/**
 * Renders `children(value)` and re-renders on its own whenever `read()` returns something new
 * after a publish. The parent does not have to render for a replay step to show up here.
 */
export function Live<T extends string | number | boolean | null>({
  store,
  read,
  children,
}: {
  store: LiveStore;
  read: () => T;
  children: (value: T) => ReactNode;
}) {
  return <>{children(useLiveValue(store, read))}</>;
}
