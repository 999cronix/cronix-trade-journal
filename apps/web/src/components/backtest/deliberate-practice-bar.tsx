"use client";
// Deliberate practice in the backtester (WB-36 / WB-37 / WB-41): scenario + hypothesis line,
// the one-click setup tag before an order, and the three-question wrap-up at the end.
import { useState } from "react";
import { Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  hypothesisOf,
  INDICATOR_BADGE,
  REVIEW_QUESTIONS,
  SCENARIOS,
  scenarioLabel,
  withReviewNotes,
  type ReviewAnswers,
} from "@/lib/backtest-practice";

/** Scenario and hypothesis of the running session, plus the fib hint from the chart. */
export function PracticeBanner({
  scenario,
  notes,
  hint,
}: {
  scenario: string;
  notes: string;
  hint: string;
}) {
  const hypothesis = hypothesisOf(notes);
  const scenarioText = SCENARIOS.find((s) => s.id === scenario)?.text;
  if (!scenario && !hypothesis && !hint) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card px-3 py-1.5 text-meta">
      <Target aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      {scenario && (
        <span title={scenarioText}>
          <span className="font-semibold">Szenario: {scenarioLabel(scenario)}</span>
          {scenarioText && <span className="text-muted-foreground"> · {scenarioText}</span>}
        </span>
      )}
      {hypothesis && (
        <span>
          <span className="font-semibold">Hypothese:</span>{" "}
          <span className="text-muted-foreground">{hypothesis}</span>
        </span>
      )}
      {hint && (
        <span role="status" className="font-semibold text-warn-text">
          {hint}
        </span>
      )}
    </div>
  );
}

/** Focus note for more than two chart layers (WB-41), in the existing warn text colour. */
export function IndicatorBadge() {
  return (
    <span
      role="status"
      title="Mehr als 2 gleichzeitige Indikatoren lenken vom Preis ab (WB-41)"
      className="inline-flex h-7 items-center rounded-md border border-[var(--border-strong)] px-2 text-meta text-warn-text"
    >
      {INDICATOR_BADGE}
    </span>
  );
}

/** Before an order: one click names the setup (playbook), one short line names the trigger. */
export function SetupTag({
  playbooks,
  setup,
  onSetup,
  trigger,
  onTrigger,
}: {
  playbooks: { id: string; name: string }[];
  setup: string;
  onSetup: (id: string) => void;
  trigger: string;
  onTrigger: (text: string) => void;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border px-3 py-2">
      <div className="text-meta font-semibold">Vor der Order: Setup + Trigger</div>
      {playbooks.length > 0 ? (
        <div role="group" aria-label="Setup wählen" className="flex flex-wrap gap-1">
          {playbooks.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={setup === p.id}
              onClick={() => onSetup(setup === p.id ? "" : p.id)}
              className={cn(
                "rounded-md border px-2 py-1 text-meta transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring",
                setup === p.id &&
                  "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground hover:bg-[var(--selected-bg)]",
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-meta text-muted-foreground">Noch kein Playbook angelegt.</p>
      )}
      <input
        value={trigger}
        onChange={(e) => onTrigger(e.target.value)}
        maxLength={80}
        aria-label="Trigger"
        placeholder="Trigger: was löst den Einstieg aus?"
        className="h-8 w-full rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-2 text-body placeholder:text-[var(--text-3)] focus-ring"
      />
    </div>
  );
}

/** Wrap-up when a session ends: notes plus three questions; answers are appended to the notes. */
export function WrapUpDialog({
  open,
  notes,
  onClose,
  onSave,
}: {
  open: boolean;
  notes: string;
  onClose: () => void;
  /** Resolves when the notes are stored; the caller then leaves the session. */
  onSave: (notes: string) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<ReviewAnswers>({ hypothesis: "", plan: "", next: "" });
  const [text, setText] = useState(notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hypothesis = hypothesisOf(notes);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await onSave(withReviewNotes(text, answers));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Speichern fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Session beenden: drei Fragen</DialogTitle>
          {hypothesis && (
            <p className="text-body text-muted-foreground">Deine Hypothese: {hypothesis}</p>
          )}
        </DialogHeader>
        {REVIEW_QUESTIONS.map((q) => (
          <label key={q.key} className="block space-y-1">
            <span className="text-meta font-semibold">{q.label}</span>
            <Textarea
              rows={2}
              value={answers[q.key]}
              onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))}
            />
          </label>
        ))}
        <label className="block space-y-1">
          <span className="text-meta font-semibold">Notizen zur Session</span>
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && <p className="text-meta text-danger-text">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Zurück zur Session
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? "Speichert…" : "Speichern und beenden"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
