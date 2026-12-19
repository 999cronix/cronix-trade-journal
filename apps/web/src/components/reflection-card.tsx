"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { OptionSelect } from "@/components/ui/option-select";
import { postJson, useApi } from "@/lib/use-api";
import {
  BEST_TAG,
  LEAKS,
  REFLECTION_CHOICES,
  factFlag,
  tightenRules,
  type ReflectionChoice,
} from "@/lib/reflection";
import { useRedact } from "@/lib/use-money";

interface Entry {
  answer: string;
  choice: string | null;
}
interface Reflection {
  period: string;
  from: string;
  to: string;
  plusWeek: boolean;
  questions: { key: string; text: string; fact: string; badShare: number | null }[];
  entries: Record<string, Entry>;
  topLeak: { tag: string; count: number } | null;
  lastAction: string | null;
  suggestedBest: string | null;
  trades: { key: string; label: string }[];
}

const CHOICE_LABEL: Record<ReflectionChoice, string> = { yes: "Yes", no: "No", unsure: "Unsure" };

/** Keeps the saved entries of the week; a save updates the screen first and the server after. */
function useReflection() {
  const { data, error } = useApi<Reflection>("/api/reflection");
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [saveError, setSaveError] = useState("");
  useEffect(() => {
    if (data) setEntries(data.entries);
  }, [data]);
  const save = async (key: string, patch: { answer?: string; choice?: string | null }) => {
    if (!data) return;
    const before = entries;
    setEntries({ ...before, [key]: { answer: "", choice: null, ...before[key], ...patch } });
    setSaveError("");
    try {
      await postJson(
        "/api/reflection",
        { scope: "week", period: data.period, key, ...patch },
        "PUT",
      );
    } catch (cause) {
      setEntries(before);
      setSaveError(cause instanceof Error ? cause.message : "Could not save.");
    }
  };
  return { data, error, entries, save, saveError };
}

/** A note that is kept when the field loses focus, not on every key. */
function Note({
  value,
  label,
  placeholder,
  onSave,
}: {
  value: string;
  label: string;
  placeholder?: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Textarea
      aria-label={label}
      placeholder={placeholder}
      rows={2}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
    />
  );
}

/** WB-26 and WB-43 b: three rotating questions with the week's facts, the leak, one action. */
export function ReflectionCard() {
  const redact = useRedact();
  const { data, error, entries, save, saveError } = useReflection();
  if (error)
    return (
      <p role="alert" className="text-meta text-danger-text">
        {error}
      </p>
    );
  if (!data) return null;
  const choices = Object.fromEntries(Object.entries(entries).map(([k, e]) => [k, e.choice]));
  const leak = LEAKS.find((l) => l.key === entries.leak_name?.choice);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-body">Weekly questions</CardTitle>
        <span className="text-meta text-muted-foreground">
          {data.period} · {data.from} to {data.to}
        </span>
      </CardHeader>
      <CardContent className="space-y-4 text-body">
        <p className="text-meta text-muted-foreground">
          Three questions this week. The numbers stay visible; your answers stay in this journal and
          are never sent to the AI.
        </p>
        {data.questions.map((q) => {
          const entry = entries[q.key];
          const flagged = factFlag(q.key, entry?.choice ?? null, q.badShare);
          return (
            <div key={q.key} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
              <p id={`rq-${q.key}`}>{q.text}</p>
              {q.fact && (
                <p
                  className={
                    flagged
                      ? "flex items-center gap-1 text-meta text-warn-text"
                      : "text-meta text-muted-foreground"
                  }
                >
                  {flagged && <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />}
                  {redact(q.fact)}
                  {flagged && " · the numbers say otherwise"}
                </p>
              )}
              <div role="group" aria-labelledby={`rq-${q.key}`} className="flex gap-2">
                {REFLECTION_CHOICES.map((c) => (
                  <Button
                    key={c}
                    size="sm"
                    variant={entry?.choice === c ? "default" : "outline"}
                    aria-pressed={entry?.choice === c}
                    onClick={() => save(q.key, { choice: entry?.choice === c ? null : c })}
                  >
                    {CHOICE_LABEL[c]}
                  </Button>
                ))}
              </div>
              <Note
                value={entry?.answer ?? ""}
                label={`Note for: ${q.text}`}
                placeholder="Note (optional)"
                onSave={(answer) => save(q.key, { answer })}
              />
            </div>
          );
        })}
        {tightenRules(choices) && (
          <p className="flex items-center gap-1 text-meta text-warn-text">
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            Tighten rules next week.
          </p>
        )}

        <div className="space-y-2 border-t pt-3">
          <p className="text-meta text-muted-foreground">This week’s repeating leak</p>
          {data.topLeak ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                {data.topLeak.tag}: {data.topLeak.count}× this week → next week’s ONE job
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  save("action", {
                    answer: `Cut “${data.topLeak!.tag}” (${data.topLeak!.count}× this week)`,
                  })
                }
              >
                Use as next week’s job
              </Button>
            </div>
          ) : (
            <p className="text-muted-foreground">No mistake tag on this week’s trades yet.</p>
          )}
          <p className="pt-1 text-meta text-muted-foreground">Name your leak (optional)</p>
          <div role="group" aria-label="Name your leak" className="flex flex-wrap gap-2">
            {LEAKS.map((l) => (
              <Button
                key={l.key}
                size="sm"
                variant={leak?.key === l.key ? "default" : "outline"}
                aria-pressed={leak?.key === l.key}
                onClick={() => save("leak_name", { choice: leak?.key === l.key ? null : l.key })}
              >
                {l.name}
              </Button>
            ))}
          </div>
          {leak && (
            <p className="text-meta">
              {leak.quote} {redact(leak.fix)}{" "}
              {leak.link && (
                <Link href={leak.link} className="underline">
                  See the size rule
                </Link>
              )}
            </p>
          )}
        </div>

        <div className="space-y-2 border-t pt-3">
          <p className="text-meta text-muted-foreground">One action this week (optional)</p>
          {data.lastAction && (
            <p className="text-meta text-muted-foreground">Last week’s action: {data.lastAction}</p>
          )}
          <Note
            value={entries.action?.answer ?? ""}
            label="One action this week"
            onSave={(answer) => save("action", { answer })}
          />
        </div>
        {saveError && (
          <p role="alert" className="text-meta text-danger-text">
            {saveError}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** WB-27: the best execution of the week, kept as a tag so the library is a filter. */
export function BestExecutionCard() {
  const { data, error, entries, save, saveError } = useReflection();
  if (error || !data) return null;
  const chosen = entries.best_trade?.choice ?? "";
  const suggested = data.trades.find((t) => t.key === data.suggestedBest);
  const prompts = [
    ["best_setup", "What did the setup look like?"],
    ["best_feel", "What did I feel when I took it?"],
    ["best_manage", "How did I manage it?"],
  ] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-body">Best execution</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-body">
        <p className="text-meta text-muted-foreground">
          Optional. Pick the trade you executed best, whatever it paid.{" "}
          <Link href={`/trades?tag=${BEST_TAG}`} className="underline">
            Open your library of good executions
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            aria-label="Best execution of the week"
            value={chosen}
            onValueChange={(key) => save("best_trade", { choice: key || null })}
          >
            <option value="">No trade picked</option>
            {data.trades.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </OptionSelect>
          {!chosen && suggested && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => save("best_trade", { choice: suggested.key })}
            >
              Suggested: {suggested.label}
            </Button>
          )}
        </div>
        {chosen &&
          prompts.map(([key, label]) => (
            <div key={key} className="space-y-1">
              <p className="text-meta text-muted-foreground">{label}</p>
              <Note
                value={entries[key]?.answer ?? ""}
                label={label}
                onSave={(answer) => save(key, { answer })}
              />
            </div>
          ))}
        {saveError && (
          <p role="alert" className="text-meta text-danger-text">
            {saveError}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
