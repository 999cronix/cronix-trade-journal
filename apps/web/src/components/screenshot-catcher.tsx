"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ImageIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OptionSelect } from "@/components/ui/option-select";
import { MAX_ATTACHMENT_SIZE } from "@/lib/attachment-validation";
import {
  SCREENSHOT_TYPES,
  imageFilesFrom,
  intakeTargetAllowed,
  pageContextFor,
} from "@/lib/screenshot-intake";
import type { MatchSuggestion, MatchTarget } from "@/lib/screenshot-matcher";

/** Tells every mounted attachment list to reload. */
export const ATTACHMENTS_CHANGED = "attachments:changed";

const keyOf = (t: MatchTarget) => `${t.ownerType}:${t.ownerId}`;

/**
 * Cmd/Ctrl+V and drag-and-drop of a screenshot anywhere on a page. The owner is only proposed
 * (S-3); the file is stored after Enter or a click on Confirm. Stays out of fields and editors.
 */
export function ScreenshotCatcher() {
  const pathname = usePathname();
  const [queue, setQueue] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [suggestion, setSuggestion] = useState<MatchSuggestion | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");
  const context = useRef<ReturnType<typeof pageContextFor>>({});
  const file = queue[0];

  const accept = useCallback((files: File[]) => {
    if (files.length === 0) return;
    context.current = pageContextFor(window.location.pathname, window.location.search);
    setSaved("");
    setFailure("");
    setQueue((q) => [...q, ...files]);
  }, []);

  useEffect(() => {
    if (pathname === "/login") return;
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return;
      if (!intakeTargetAllowed(event.target as HTMLElement | null)) return;
      const files = imageFilesFrom(event.clipboardData.items);
      if (files.length === 0) return;
      event.preventDefault();
      accept(files);
    };
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.items ?? []).some(
        (item) => item.kind === "file" && SCREENSHOT_TYPES.includes(item.type),
      );
    let depth = 0;
    const onEnter = (event: DragEvent) => {
      if (hasFiles(event)) {
        depth++;
        setDragging(true);
      }
    };
    const onLeave = (event: DragEvent) => {
      if (hasFiles(event) && --depth <= 0) {
        depth = 0;
        setDragging(false);
      }
    };
    const onOver = (event: DragEvent) => {
      if (hasFiles(event) && intakeTargetAllowed(event.target as HTMLElement | null))
        event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (event.defaultPrevented || !event.dataTransfer) return;
      if (!intakeTargetAllowed(event.target as HTMLElement | null)) return;
      const files = imageFilesFrom(
        Array.from(event.dataTransfer.items).map((item) => ({
          kind: item.kind,
          type: item.type,
          getAsFile: () => item.getAsFile(),
        })),
      );
      if (files.length === 0) return;
      event.preventDefault();
      accept(files);
    };
    document.addEventListener("paste", onPaste);
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("dragover", onOver);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("drop", onDrop);
    };
  }, [pathname, accept]);

  // The preview URL lives exactly as long as its file is shown (PERF-18).
  const [previewUrl, setPreviewUrl] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Ask the server who this screenshot most likely belongs to.
  useEffect(() => {
    if (!file) return;
    setSuggestion(null);
    if (file.size > MAX_ATTACHMENT_SIZE) {
      setFailure("Files must be 8 MB or smaller.");
      return;
    }
    const params = new URLSearchParams({
      filename: file.name,
      lastModified: String(file.lastModified),
    });
    const { tradeId, planId, date } = context.current;
    if (tradeId) params.set("tradeId", tradeId);
    if (planId) params.set("planId", planId);
    if (date) params.set("date", date);
    const abort = new AbortController();
    fetch(`/api/attachments/suggest?${params}`, { signal: abort.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error);
        setSuggestion(body);
        setChoice(keyOf(body.primary));
      })
      .catch((err) => {
        if (!abort.signal.aborted)
          setFailure(err instanceof Error ? err.message : "No suggestion.");
      });
    return () => abort.abort();
  }, [file]);

  const dismiss = useCallback(() => {
    setQueue((q) => q.slice(1));
    setSuggestion(null);
    setFailure("");
  }, []);

  const options = suggestion ? [suggestion.primary, ...suggestion.alternatives] : [];
  const target = options.find((o) => keyOf(o) === choice);

  const confirm = useCallback(async () => {
    if (!file || !target || busy) return;
    setBusy(true);
    setFailure("");
    try {
      const body = new FormData();
      body.append("type", target.ownerType);
      body.append("id", target.ownerId);
      body.append("file", file);
      const r = await fetch("/api/attachments", { method: "POST", body });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error);
      window.dispatchEvent(new Event(ATTACHMENTS_CHANGED));
      setSaved(`Saved to ${target.label}`);
      dismiss();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }, [file, target, busy, dismiss]);

  // Enter confirms, Escape discards, as long as focus is not on a control that uses those keys.
  useEffect(() => {
    if (!file) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") dismiss();
      else if (
        event.key === "Enter" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !(event.target as HTMLElement | null)?.closest(
          "button,a,input,textarea,select,[role='combobox'],[role='option'],[role='dialog']",
        )
      ) {
        event.preventDefault();
        void confirm();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [file, confirm, dismiss]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(""), 3000);
    return () => clearTimeout(timer);
  }, [saved]);

  return (
    <>
      {dragging && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-2 z-[var(--z-overlay)] grid place-items-center rounded-lg border-2 border-dashed border-[var(--border-control)] bg-[var(--scrim)]"
        >
          <span className="flex items-center gap-2 text-title">
            <ImageIcon className="size-5" /> Drop a screenshot to attach it
          </span>
        </div>
      )}
      <div aria-live="polite" className="sr-only">
        {saved}
      </div>
      {(file || saved) && (
        <section
          aria-label="Screenshot"
          className="fixed bottom-4 right-4 z-[var(--z-toast)] w-[min(24rem,calc(100vw-32px))] space-y-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-modal"
        >
          {file ? (
            <>
              <div className="flex items-start gap-3">
                {previewUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt={file.name}
                    className="h-24 w-32 shrink-0 rounded-sm border object-contain"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-body font-semibold">{file.name}</p>
                  <p className="text-meta text-muted-foreground">
                    {suggestion
                      ? `Attach to ${target?.label ?? "…"}`
                      : failure
                        ? ""
                        : "Looking for the matching trade…"}
                    {queue.length > 1 ? ` · ${queue.length - 1} more waiting` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label="Discard screenshot"
                  onClick={dismiss}
                >
                  <X />
                </Button>
              </div>
              {suggestion && options.length > 1 && (
                <OptionSelect
                  value={choice}
                  onValueChange={setChoice}
                  aria-label="Change where this screenshot goes"
                >
                  {options.map((o) => (
                    <option key={keyOf(o)} value={keyOf(o)}>
                      {o.label}
                    </option>
                  ))}
                </OptionSelect>
              )}
              {failure && (
                <p role="alert" className="text-meta text-danger-text">
                  {failure}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
                <span className="text-meta text-muted-foreground">
                  Enter to confirm · Esc to discard
                </span>
                <Button
                  type="button"
                  size="sm"
                  disabled={!target || busy}
                  onClick={() => void confirm()}
                >
                  {busy ? "Saving…" : "Confirm"}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-body">{saved}</p>
          )}
        </section>
      )}
    </>
  );
}
