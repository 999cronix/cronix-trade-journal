"use client";

import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NoteSuggestions } from "@/lib/note-extract";
import { postJson } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type Pick = { kind: "emotion" | "followedPlan" | "mistake" | "tag"; label: string; quote: string };

/**
 * Journal → "Fill from note": the AI reads the trade's own note (typed or dictated) and
 * suggests fields, each with the words it rests on. Nothing is saved until you apply it.
 */
export function NoteFields({
  tradeKey,
  beforeRun,
  onApply,
}: {
  tradeKey: string;
  /** save the note being typed first, so the AI reads the latest words */
  beforeRun: () => Promise<unknown> | void;
  onApply: (s: NoteSuggestions) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<NoteSuggestions | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());

  const picks: Pick[] = result
    ? [
        ...(result.emotion
          ? [
              {
                kind: "emotion" as const,
                label: `State: ${result.emotion.value}`,
                quote: result.emotion.quote,
              },
            ]
          : []),
        ...(result.followedPlan
          ? [
              {
                kind: "followedPlan" as const,
                label: result.followedPlan.value ? "Plan followed" : "Plan broken",
                quote: result.followedPlan.quote,
              },
            ]
          : []),
        ...result.mistakes.map((m) => ({
          kind: "mistake" as const,
          label: `Mistake: ${m.value}`,
          quote: m.quote,
        })),
        ...result.tags.map((t) => ({
          kind: "tag" as const,
          label: `Tag: ${t.value}`,
          quote: t.quote,
        })),
      ]
    : [];
  const id = (p: Pick) => `${p.kind}:${p.label}`;

  async function run() {
    setBusy(true);
    setError("");
    try {
      await beforeRun();
      setResult(await postJson<NoteSuggestions>("/api/ai/extract", { key: tradeKey }));
      setOff(new Set());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the note.");
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!result) return;
    const on = (p: Pick) => !off.has(id(p));
    const keep = (kind: Pick["kind"], label: string) =>
      on(picks.find((p) => p.kind === kind && p.label.endsWith(label))!);
    onApply({
      emotion: result.emotion && keep("emotion", result.emotion.value) ? result.emotion : null,
      followedPlan:
        result.followedPlan && on(picks.find((p) => p.kind === "followedPlan")!)
          ? result.followedPlan
          : null,
      mistakes: result.mistakes.filter((m) => keep("mistake", m.value)),
      tags: result.tags.filter((t) => keep("tag", t.value)),
    });
    setResult(null);
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run()}>
        <Sparkles /> {busy ? "Reading note…" : "Fill fields from note"}
      </Button>
      {error && <p className="text-meta text-danger-text">{error}</p>}
      {result && (
        <div className="space-y-2 rounded-md border bg-muted/40 p-2 text-meta">
          {picks.length ? (
            <>
              <ul className="space-y-1">
                {picks.map((p) => {
                  const on = !off.has(id(p));
                  return (
                    <li key={id(p)}>
                      <button
                        type="button"
                        onClick={() => {
                          const next = new Set(off);
                          if (on) next.add(id(p));
                          else next.delete(id(p));
                          setOff(next);
                        }}
                        className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left hover:bg-accent"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded border",
                            on &&
                              "border-2 border-[var(--focus)] bg-[var(--selected-bg)] text-foreground",
                          )}
                        >
                          {on && <Check className="size-2.5" strokeWidth={3} />}
                        </span>
                        <span>
                          <span className="">{p.label}</span>
                          <span className="text-muted-foreground"> · “{p.quote}”</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex gap-2">
                <Button size="sm" onClick={apply}>
                  Apply selected
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
                  Dismiss
                </Button>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              Nothing in the note clearly supports a field. Say how you felt, whether you followed
              the plan and what went wrong.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
