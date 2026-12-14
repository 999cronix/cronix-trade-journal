export interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
}

export const dictationError = (code: string) => {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone or speech access was blocked. Allow microphone access in your browser and system settings, then try again.";
    case "audio-capture":
      return "No microphone is available. Connect or enable a microphone, then try again.";
    case "no-speech":
      return "No speech was detected. Try again and speak after the button says Listening.";
    case "network":
      return "This browser could not reach its speech recognition service. Try Chrome with an internet connection, or use keyboard dictation below.";
    case "language-not-supported":
      return "This browser does not support dictation in your current language. Use keyboard dictation below.";
    default:
      return "Speech recognition could not start in this browser. Try Chrome, or use keyboard dictation below.";
  }
};

/** One recognition session. Final results are batched; handlers are detached on disposal. */
export function createDictationSession(
  recognizer: SpeechRecognizer,
  callbacks: {
    onText(text: string): void;
    onState(state: "starting" | "listening" | "idle"): void;
    onError(message: string): void;
  },
  language: string,
) {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
  };
  const detach = () => {
    clear();
    active = false;
    recognizer.onstart = recognizer.onresult = recognizer.onend = recognizer.onerror = null;
  };
  const fail = (message: string) => {
    if (!active) return;
    detach();
    try {
      recognizer.abort();
    } catch {}
    callbacks.onState("idle");
    callbacks.onError(message);
  };
  recognizer.lang = language;
  recognizer.continuous = true;
  recognizer.interimResults = false;
  recognizer.onstart = () => {
    clear();
    if (active) callbacks.onState("listening");
  };
  recognizer.onresult = (event) => {
    if (!active) return;
    const parts: string[] = [];
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result?.isFinal && result[0]?.transcript.trim()) parts.push(result[0].transcript.trim());
    }
    if (parts.length) callbacks.onText(parts.join(" "));
  };
  recognizer.onend = () => {
    detach();
    callbacks.onState("idle");
  };
  recognizer.onerror = (event) => fail(dictationError(event.error));
  return {
    start() {
      callbacks.onState("starting");
      timer = setTimeout(() => fail(dictationError("timeout")), 10000);
      try {
        recognizer.start();
      } catch (error) {
        fail(
          dictationError(
            error instanceof Error && error.name === "NotAllowedError" ? "not-allowed" : "start",
          ),
        );
      }
    },
    stop() {
      if (!active) return;
      clear();
      // stop() allows the engine to deliver its final transcript before onend.
      try {
        recognizer.stop();
      } catch {
        detach();
      }
      callbacks.onState("idle");
    },
    dispose() {
      detach();
      try {
        recognizer.abort();
      } catch {}
    },
  };
}

/**
 * Cleans a transcript pasted from a phone dictation app (e.g. via Universal Clipboard): normalises
 * line breaks, drops leading `[mm:ss]` stamps, joins hard-wrapped lines into sentences and keeps
 * blank-line paragraph breaks. Pure text work, nothing leaves the machine.
 */
export function normalizeTranscriptText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .map((line) => line.replace(/^\s*\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "").trim())
        .filter(Boolean)
        .join(" ")
        .replace(/[ \t]+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}

/** ⌘⇧V opens the paste-transcript popover from the page itself or the note's own field, not over other dialogs. */
export function canOpenPasteTranscript(state: {
  activeIsBody: boolean;
  activeInOwnNote: boolean;
  otherDialogOpen: boolean;
}): boolean {
  return !state.otherDialogOpen && (state.activeIsBody || state.activeInOwnNote);
}
