"use client";

import { useEffect, useId, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ClipboardPaste, Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { HoverHint } from "@/components/ui/tooltip";
import {
  canOpenPasteTranscript,
  createDictationSession,
  dictationError,
  normalizeTranscriptText,
  type SpeechRecognizer,
} from "@/lib/dictation";

const CLOUD_NOTICE =
  "Browser dictation may send your audio to the browser vendor’s speech service. “Paste transcript” stays fully on this computer.";

/** Offline path: text transcribed on the phone (Universal Clipboard, .txt/.md file) is cleaned and inserted. */
function PasteTranscript({
  onText,
  onPrepare,
}: {
  onText: (text: string) => void;
  onPrepare: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "v"))
        return;
      const active = document.activeElement;
      // The note field lives in the same card as this button.
      const card = root.current?.closest("[data-surface='module']");
      const allowed = canOpenPasteTranscript({
        activeIsBody: !active || active === document.body,
        activeInOwnNote:
          !!card &&
          !!active &&
          card.contains(active) &&
          !!active.closest("textarea, [contenteditable]"),
        otherDialogOpen: !!document.querySelector("[role='dialog'], [role='alertdialog']"),
      });
      if (!allowed) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const insert = () => {
    const text = normalizeTranscriptText(value);
    if (!text) {
      setError("Paste or drop some text first.");
      return;
    }
    onPrepare();
    onText(text);
    setValue("");
    setError("");
    setOpen(false);
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(txt|md)$/i.test(file.name) || file.size > 1_000_000) {
      setError("Use a .txt or .md file under 1 MB.");
      return;
    }
    setError("");
    setValue(await file.text());
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <span ref={root} className="inline-flex">
          <HoverHint content="Paste a transcript from your phone's dictation app (⌘⇧V)">
            <Popover.Trigger asChild>
              <Button type="button" variant="outline" size="sm" aria-keyshortcuts="Meta+Shift+V">
                <ClipboardPaste />
                Paste transcript
              </Button>
            </Popover.Trigger>
          </HoverHint>
        </span>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          aria-label="Paste transcript"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="journal-popup z-[var(--z-popover)] max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-24px)] space-y-3 overflow-y-auto rounded-lg border bg-card p-4 text-read"
        >
          <label htmlFor={`${id}-text`} className="block text-meta text-muted-foreground">
            Transcript from your phone
          </label>
          <Textarea
            id={`${id}-text`}
            value={value}
            rows={6}
            onChange={(event) => setValue(event.target.value)}
            onDrop={(event) => {
              // Dropped text keeps the browser's default insertion; only files are read here.
              if (event.dataTransfer.files.length === 0) return;
              event.preventDefault();
              void readFile(event.dataTransfer.files[0]);
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                insert();
              }
            }}
            placeholder="Paste here, or drop a .txt / .md file…"
          />
          {error && (
            <p role="alert" className="text-meta text-danger-text">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={insert}>
              Insert (⌘↵)
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Browser speech recognition requires microphone permission and sometimes a network service. */
export function VoiceNote({
  onText,
  onPrepare,
}: {
  onText: (text: string) => void;
  onPrepare: () => void;
}) {
  const [state, setState] = useState<"idle" | "starting" | "listening">("idle");
  const [error, setError] = useState("");
  const [keyboardHint, setKeyboardHint] = useState(false);
  const noticeId = useId();
  const callback = useRef(onText);
  callback.current = onText;
  const session = useRef<ReturnType<typeof createDictationSession> | null>(null);
  useEffect(() => () => session.current?.dispose(), []);

  const showError = (message: string) => {
    setError(message);
  };
  const toggle = () => {
    if (state !== "idle") {
      session.current?.stop();
      return;
    }
    session.current?.dispose();
    setKeyboardHint(false);
    setError("");
    onPrepare();
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognizer;
      webkitSpeechRecognition?: new () => SpeechRecognizer;
    };
    const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Constructor) {
      showError(
        "This browser does not support speech recognition. Open the journal in Chrome, or use keyboard dictation below.",
      );
      return;
    }
    try {
      session.current = createDictationSession(
        new Constructor(),
        {
          onText: (text) => callback.current(text),
          onState: setState,
          onError: showError,
        },
        navigator.language || "en-US",
      );
      session.current.start();
    } catch {
      showError(dictationError("start"));
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-2">
      <PasteTranscript onText={onText} onPrepare={onPrepare} />
      <Popover.Root
        open={Boolean(error)}
        onOpenChange={(open) => {
          if (!open) setError("");
        }}
      >
        <div className="relative shrink-0">
          <Popover.Anchor asChild>
            <span className="inline-flex">
              <HoverHint content={CLOUD_NOTICE}>
                <Button
                  type="button"
                  variant={state === "idle" ? "outline" : "destructive"}
                  size="sm"
                  onClick={toggle}
                  aria-pressed={state !== "idle"}
                  aria-describedby={`${noticeId}-cloud`}
                >
                  {state === "idle" ? <Mic /> : <MicOff />}
                  {state === "starting"
                    ? "Starting…"
                    : state === "listening"
                      ? "Listening · Stop"
                      : "Dictate"}
                </Button>
              </HoverHint>
              <span id={`${noticeId}-cloud`} className="sr-only">
                {CLOUD_NOTICE}
              </span>
            </span>
          </Popover.Anchor>
          <Popover.Portal>
            <Popover.Content
              aria-label="Dictation help"
              align="end"
              sideOffset={8}
              collisionPadding={12}
              onCloseAutoFocus={(event) => {
                if (keyboardHint) {
                  event.preventDefault();
                  onPrepare();
                }
              }}
              className="journal-popup z-[var(--z-popover)] max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-24px)] space-y-3 overflow-y-auto rounded-lg border bg-card p-4 text-read"
            >
              <p role="alert">{error}</p>
              <p className="text-muted-foreground">{CLOUD_NOTICE}</p>
              <p className="text-muted-foreground">
                Keyboard dictation types directly into your note. Use your keyboard’s microphone key
                or your system’s dictation shortcut. On Mac, enable Dictation in System Settings →
                Keyboard.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    session.current?.dispose();
                    setError("");
                    setKeyboardHint(true);
                    onPrepare();
                  }}
                >
                  Use keyboard dictation
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setError("")}>
                  Dismiss
                </Button>
              </div>
            </Popover.Content>
          </Popover.Portal>
          {keyboardHint && (
            <span role="status" className="sr-only">
              Note ready. Press your keyboard’s microphone key or dictation shortcut to speak.
            </span>
          )}
        </div>
      </Popover.Root>
    </div>
  );
}
