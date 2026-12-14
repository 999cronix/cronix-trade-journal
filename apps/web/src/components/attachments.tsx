"use client";
import { useConfirm } from "@/components/ui/use-confirm";
import { HoverHint } from "./ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FolderInput, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { postJson, useApi } from "@/lib/use-api";
import type { MatchSuggestion, MatchTarget } from "@/lib/screenshot-matcher";
import { ATTACHMENTS_CHANGED } from "./screenshot-catcher";

/** Where an attachment can be moved to: the places the matcher proposes, minus where it is now. */
function MoveMenu({
  name,
  current,
  onMove,
  onError,
}: {
  name: string;
  current: { type: string; id: string };
  onMove: (target: MatchTarget) => void;
  onError: (message: string) => void;
}) {
  const [targets, setTargets] = useState<MatchTarget[] | null>(null);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) return;
        setTargets(null);
        fetch(`/api/attachments/suggest?filename=${encodeURIComponent(name)}`)
          .then(async (r) => {
            const body = (await r.json()) as MatchSuggestion & { error?: string };
            if (!r.ok) throw new Error(body.error);
            setTargets(
              [body.primary, ...body.alternatives].filter(
                (t) => !(t.ownerType === current.type && t.ownerId === current.id),
              ),
            );
          })
          .catch((e) => onError(e instanceof Error ? e.message : "Could not load places."));
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Move ${name} to…`}
        >
          <FolderInput className="h-3 w-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {targets === null && (
          <p className="px-2 py-1.5 text-meta text-muted-foreground">Loading…</p>
        )}
        {targets?.length === 0 && (
          <p className="px-2 py-1.5 text-meta text-muted-foreground">No other place found.</p>
        )}
        {targets?.map((t) => (
          <DropdownMenuItem key={`${t.ownerType}:${t.ownerId}`} onSelect={() => onMove(t)}>
            {t.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function Attachments({
  type,
  id,
  large,
}: {
  /** Chart-sized: tall drop zone, full-width previews. */
  large?: boolean;
  type: "trade" | "day" | "note" | "missed" | "plan" | "outlook" | "prop-account" | "prop-entry";
  id: string;
}) {
  const { data, error, refresh } = useApi<{
    attachments: { id: string; name: string; mime: string; size: number }[];
  }>(`/api/attachments?type=${type}&id=${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<number | null>(null);

  // A screenshot pasted or dropped anywhere on the page lands here without a reload.
  useEffect(() => {
    window.addEventListener(ATTACHMENTS_CHANGED, refresh);
    return () => window.removeEventListener(ATTACHMENTS_CHANGED, refresh);
  }, [refresh]);
  const images = (data?.attachments ?? []).filter((a) => a.mime.startsWith("image/"));

  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    setFailure("");
    try {
      for (const file of files) {
        const body = new FormData();
        body.append("type", type);
        body.append("id", id);
        body.append("file", file);
        const r = await fetch("/api/attachments", { method: "POST", body });
        const result = await r.json();
        if (!r.ok) throw new Error(result.error);
      }
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const { ask, dialog } = useConfirm();
  return (
    <>
      <div className={`space-y-3 ${large ? "" : "border-t pt-3"}`}>
        <div
          tabIndex={0}
          data-screenshot-zone
          aria-label="Attachments — click and press Ctrl+V or Cmd+V to paste a screenshot"
          className={`flex flex-wrap items-center gap-2 rounded-md border border-dashed border-input p-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring ${large ? "min-h-40 justify-center text-center" : ""}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            const files = Array.from(e.dataTransfer.files);
            if (files.length === 0) return;
            e.preventDefault();
            void upload(files);
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.items)
              .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
              .map((item) => item.getAsFile())
              .filter((file): file is File => file !== null);
            if (files.length === 0) return;
            e.preventDefault();
            void upload(files);
          }}
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Paperclip />
            {busy ? "Uploading…" : "Add attachment"}
          </Button>
          <span className="text-meta text-muted-foreground">
            Images or PDF · up to 8 MB each · click here and press Ctrl+V (Cmd+V on Mac) to paste a
            screenshot
          </span>
        </div>
        <input
          ref={input}
          aria-label="Upload attachment"
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          className="hidden"
          multiple
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            await upload(files);
            if (input.current) input.current.value = "";
          }}
        />
        {(failure || error) && (
          <p role="alert" className="text-meta text-danger-text">
            {failure || error}
          </p>
        )}
        <div className={`grid gap-2 ${large ? "grid-cols-1" : "grid-cols-2"}`}>
          {data?.attachments.map((a) => (
            <div key={a.id} className="min-w-0 rounded-md border p-2">
              <HoverHint content={a.name}>
                <a
                  href={`/api/attachments/${a.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block"
                  onClick={(e) => {
                    // Images open in the viewer; a modified click still opens the file itself.
                    if (!a.mime.startsWith("image/") || e.metaKey || e.ctrlKey || e.shiftKey)
                      return;
                    e.preventDefault();
                    setViewing(images.findIndex((i) => i.id === a.id));
                  }}
                >
                  {a.mime.startsWith("image/") && (
                    <img
                      src={`/api/attachments/${a.id}`}
                      alt={a.name}
                      loading="lazy"
                      decoding="async"
                      className={`mb-2 w-full rounded object-contain ${large ? "max-h-[28rem]" : "h-28"}`}
                    />
                  )}
                  <span className="block truncate text-meta underline">{a.name}</span>
                </a>
              </HoverHint>
              <div className="mt-1 flex items-center justify-between text-meta text-muted-foreground">
                <span>{Math.round(a.size / 1024)} KB</span>
                <span className="flex items-center">
                  <MoveMenu
                    name={a.name}
                    current={{ type, id }}
                    onError={setFailure}
                    onMove={async (target) => {
                      try {
                        await postJson(
                          `/api/attachments/${a.id}`,
                          { type: target.ownerType, id: target.ownerId },
                          "PATCH",
                        );
                        refresh();
                      } catch (e) {
                        setFailure(e instanceof Error ? e.message : String(e));
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    aria-label={`Remove ${a.name}`}
                    onClick={async () => {
                      if (!(await ask({ title: `Remove ${a.name}?`, confirm: "Remove" }))) return;
                      try {
                        await postJson(`/api/attachments/${a.id}`, undefined, "DELETE");
                        refresh();
                      } catch (e) {
                        setFailure(String(e));
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {dialog}
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        {viewing !== null && images[viewing] && (
          <DialogContent
            className="max-w-[min(96vw,80rem)]"
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") setViewing((viewing + 1) % images.length);
              else if (e.key === "ArrowLeft")
                setViewing((viewing - 1 + images.length) % images.length);
            }}
          >
            <DialogHeader>
              <DialogTitle className="truncate">{images[viewing].name}</DialogTitle>
              <DialogDescription>
                {viewing + 1} of {images.length} · arrow keys for the next image
              </DialogDescription>
            </DialogHeader>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/attachments/${images[viewing].id}`}
              alt={images[viewing].name}
              className="max-h-[70dvh] w-full rounded-sm object-contain"
            />
            {images.length > 1 && (
              <div className="flex justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewing((viewing - 1 + images.length) % images.length)}
                >
                  <ChevronLeft /> Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewing((viewing + 1) % images.length)}
                >
                  Next <ChevronRight />
                </Button>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
