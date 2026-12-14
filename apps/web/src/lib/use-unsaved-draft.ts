"use client";

import { useCallback, useEffect, useRef } from "react";

/** Local-only draft protection (browser localStorage, never the database). */
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const draftStorageKey = (name: string) => `tj:draft:${name}`;

export function readDraft<T>(store: StorageLike, name: string): T | null {
  try {
    const raw = store.getItem(draftStorageKey(name));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeDraft(store: StorageLike, name: string, value: unknown): void {
  try {
    store.setItem(draftStorageKey(name), JSON.stringify(value));
  } catch {
    // Drafts are best effort; a full or blocked storage must not break the form.
  }
}

export function clearDraft(store: StorageLike, name: string): void {
  try {
    store.removeItem(draftStorageKey(name));
  } catch {
    // see writeDraft
  }
}

/** True when every field is blank, so there is nothing worth keeping or warning about. */
export function isDraftEmpty(value: Record<string, unknown>): boolean {
  return Object.values(value).every((field) =>
    Array.isArray(field) ? field.length === 0 : typeof field === "string" ? !field.trim() : !field,
  );
}

/**
 * Decides whether leaving the page should warn. After `discard()` (a successful save) the value
 * stays clean until it actually changes, even if the component re-renders with the same value.
 */
export function createDraftGuard() {
  let last: unknown;
  let discarded: unknown;
  return {
    isDirty(value: Record<string, unknown>, enabled: boolean): boolean {
      last = value;
      return enabled && !isDraftEmpty(value) && value !== discarded;
    },
    discard() {
      discarded = last;
    },
  };
}

/**
 * Keeps `value` in localStorage while it is non-empty and warns before the tab closes.
 * `restore()` reads the saved draft; `discard()` after saving. `enabled=false` turns it all off.
 */
export function useUnsavedDraft<T extends Record<string, unknown>>(
  name: string,
  value: T,
  enabled = true,
) {
  const empty = isDraftEmpty(value);
  const guard = useRef(createDraftGuard());
  const dirty = useRef(false);
  dirty.current = guard.current.isDirty(value, enabled);
  useEffect(() => {
    if (!enabled) return;
    if (empty) clearDraft(localStorage, name);
    else writeDraft(localStorage, name, value);
  }, [name, value, empty, enabled]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const restore = useCallback(() => readDraft<T>(localStorage, name), [name]);
  const discard = useCallback(() => {
    guard.current.discard();
    dirty.current = false;
    clearDraft(localStorage, name);
  }, [name]);
  return { restore, discard };
}
