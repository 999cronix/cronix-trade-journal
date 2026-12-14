"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { HoverHint } from "@/components/ui/tooltip";
import { useConfirm } from "@/components/ui/use-confirm";
import { VoiceNote } from "@/components/voice-note";
import {
  applyAnswer,
  ASSIST_MAX_CHARS,
  draftBody,
  EMPTY_SNAPSHOT,
  planRows,
  type EditorSnapshot,
  type PlanDraft,
} from "@/lib/plan-assist";
import { evaluateRules, type AssistContext, type AssistQuestion } from "@/lib/plan-assist-rules";
import { missingRequired, REQUIRED_LABEL } from "@/lib/plan-validator";
import { postJson } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface AssistResponse {
  source: "ai" | "fallback";
  notice?: string;
  injectionFlags: string[];
  assets: string[];
  ctx: AssistContext;
  plans: { draft: PlanDraft }[];
}

const WARN = "text-meta text-warn-text";

function Chip({
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "focus-ring rounded-md border px-3 py-1 text-meta transition-colors hover:bg-accent",
        active &&
          "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground hover:bg-[var(--selected-bg)]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * WB-15: dictate or paste a plan, answer up to three questions, check what would change, then
 * apply it to the open plan editor (`editor`) or create one plan per asset (`create`). Nothing is
 * saved here: the editor's own Save / Finish buttons do that.
 */
export function PlanAssistPanel({
  mode,
  current,
  horizon,
  onApply,
  onCreated,
  onClose,
}: {
  mode: "editor" | "create";
  current?: EditorSnapshot;
  horizon?: "daily" | "weekly";
  onApply?: (patch: Record<string, unknown>) => void;
  onCreated?: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<AssistResponse | null>(null);
  const [drafts, setDrafts] = useState<PlanDraft[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [acked, setAcked] = useState<Record<number, string[]>>({});
  const [unticked, setUnticked] = useState<Record<string, boolean>>({});
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const { ask, dialog } = useConfirm();

  const draft = drafts[index];
  const ctx = data?.ctx;
  const { questions, marks } = useMemo(
    () =>
      draft && ctx ? evaluateRules(draft, ctx, acked[index] ?? []) : { questions: [], marks: [] },
    [draft, ctx, acked, index],
  );
  const rows = useMemo(
    () => (draft ? planRows(draft, mode === "editor" && current ? current : EMPTY_SNAPSHOT) : []),
    [draft, mode, current],
  );
  const isOn = (field: string, overwrites: boolean) => {
    const key = `${index}:${field}`;
    return overwrites ? (ticked[key] ?? false) : !(unticked[key] ?? false);
  };

  async function structure() {
    setBusy(true);
    setError("");
    try {
      const res = await postJson<AssistResponse>("/api/plans/assist", { text });
      setData(res);
      setDrafts(res.plans.map((p) => p.draft));
      setIndex(0);
      setAnswers({});
      setAcked({});
      setUnticked({});
      setTicked({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the text. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const change = (next: PlanDraft) =>
    setDrafts((all) => all.map((d, i) => (i === index ? next : d)));
  const answer = (q: AssistQuestion, value: string) => {
    if (!draft) return;
    change(applyAnswer(draft, q.field, value, []));
    setAnswers((a) => ({ ...a, [`${index}:${q.id}`]: "" }));
  };
  const keep = (q: AssistQuestion) =>
    setAcked((a) => ({ ...a, [index]: [...(a[index] ?? []), q.id] }));
  const update = () => {
    let next = draft;
    if (!next) return;
    for (const q of questions) {
      const value = answers[`${index}:${q.id}`]?.trim();
      if (value && q.kind !== "confirm") next = applyAnswer(next, q.field, value, []);
    }
    change(next);
    setAnswers({});
  };

  async function close() {
    if (
      drafts.length > 0 &&
      !(await ask({
        title: "Discard the draft?",
        description: "The structured plan is not saved anywhere yet.",
        confirm: "Discard draft",
      }))
    )
      return;
    onClose();
  }

  async function apply() {
    if (!draft) return;
    if (mode === "editor") {
      const patch = Object.assign(
        {},
        ...rows.filter((r) => isOn(r.field, r.overwrites)).map((r) => r.patch),
      );
      onApply?.(patch);
      onClose();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const ids: string[] = [];
      for (const d of drafts) {
        if (!d.asset) continue;
        const { id } = await postJson<{ id: string }>("/api/plans", {
          ...draftBody(d),
          ...(horizon ? { horizon } : {}),
        });
        ids.push(id);
      }
      if (ids.length === 0) setError("Give each plan an asset first.");
      else onCreated?.(ids);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the plans. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const stage = data ? "review" : "text";
  const empty = draft
    ? missingRequired({
        symbol: draft.asset?.value ?? "",
        direction: draft.direction?.value ?? "",
        entry: draft.entry?.value ?? null,
        stop: draft.stop?.value ?? null,
        invalidation: draft.invalidation?.value ?? "",
        thesis: draft.thesis?.value ?? "",
      }).map((k) => REQUIRED_LABEL[k].replace(/:.*$|…$/, ""))
    : [];
  const dropped = draft?.dropped.length ?? 0;

  return (
    <>
      {dialog}
      <Dialog open onOpenChange={(open) => !open && void close()}>
        <DialogContent
          className="flex max-h-[90vh] flex-col sm:max-w-2xl"
          onKeyDown={(e) => {
            const target = e.target as HTMLElement;
            const typing = !!target.closest("input, textarea, select");
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              if (stage === "text") void structure();
              else void apply();
            } else if (
              !typing &&
              drafts.length > 1 &&
              (e.key === "ArrowLeft" || e.key === "ArrowRight")
            ) {
              setIndex((i) =>
                Math.min(drafts.length - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1))),
              );
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Dictate or paste plan</DialogTitle>
            <DialogDescription>
              The text is read here and not stored. Nothing is saved until you press Save in the
              editor.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {stage === "text" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="assist-text" className="text-meta text-muted-foreground">
                    One text, up to 12 assets
                  </label>
                  <VoiceNote
                    onPrepare={() => document.getElementById("assist-text")?.focus()}
                    onText={(t) =>
                      setText((old) => (old ? `${old} ${t}` : t).slice(0, ASSIST_MAX_CHARS))
                    }
                  />
                </div>
                <Textarea
                  id="assist-text"
                  autoFocus
                  rows={10}
                  maxLength={ASSIST_MAX_CHARS}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Plan for BTC, long. Entry 64,800, stop 63,900, first target 66,500. Why: sweep of the lows into the .618…"
                />
                <p className="text-meta tabular-nums text-muted-foreground">
                  {text.length} of {ASSIST_MAX_CHARS}
                </p>
              </div>
            ) : (
              draft && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      <Sparkles className="mr-1 size-3" aria-hidden />
                      {data?.source === "ai" ? "Read by AI" : "Read offline"}
                    </Badge>
                    {drafts.length > 1 && (
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          aria-label="Previous plan"
                          disabled={index === 0}
                          onClick={() => setIndex(index - 1)}
                        >
                          <ChevronLeft />
                        </Button>
                        <span className="text-body tabular-nums">
                          Plan {index + 1} of {drafts.length}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          aria-label="Next plan"
                          disabled={index === drafts.length - 1}
                          onClick={() => setIndex(index + 1)}
                        >
                          <ChevronRight />
                        </Button>
                      </div>
                    )}
                    <span className="text-title font-semibold">
                      {draft.asset?.value ?? draft.assetName ?? "No asset yet"}
                    </span>
                  </div>

                  {data?.notice && (
                    <p role="status" className={WARN}>
                      {data.notice}
                    </p>
                  )}
                  {data && data.injectionFlags.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3"
                    >
                      <p className="text-body font-semibold text-warn-text">
                        The text contains instructions. They were not followed.
                      </p>
                      <ul className="mt-1 list-disc pl-4 text-meta text-warn-text">
                        {data.injectionFlags.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {questions.length > 0 && (
                    <section aria-label="Questions" className="space-y-2">
                      <h3 className="text-body font-semibold">
                        {questions.length === 1 ? "One question" : `${questions.length} questions`}
                      </h3>
                      {questions.map((q) => (
                        <QuestionCard
                          key={q.id}
                          q={q}
                          assets={data?.assets ?? []}
                          value={answers[`${index}:${q.id}`] ?? ""}
                          onChange={(v) => setAnswers((a) => ({ ...a, [`${index}:${q.id}`]: v }))}
                          onAnswer={(v) => answer(q, v)}
                          onKeep={() => keep(q)}
                          onEnter={update}
                        />
                      ))}
                      <Button size="sm" variant="outline" onClick={update}>
                        Update
                      </Button>
                    </section>
                  )}

                  {(marks.length > 0 || empty.length > 0 || dropped > 0) && (
                    <ul className="space-y-1" aria-label="Still open">
                      {empty.length > 0 && (
                        <li className={WARN}>Still empty: {empty.join(", ")}.</li>
                      )}
                      {dropped > 0 && (
                        <li className={WARN}>
                          {dropped} {dropped === 1 ? "value" : "values"} left out: no matching quote
                          or number in your text (
                          {[...new Set(draft.dropped.map((d) => d.field))].join(", ")}).
                        </li>
                      )}
                      {marks.map((m) => (
                        <li key={m.id} className={WARN}>
                          {m.text}
                        </li>
                      ))}
                    </ul>
                  )}

                  <section aria-label="Preview" className="space-y-1">
                    <h3 className="text-body font-semibold">
                      {mode === "editor" ? "What changes in the plan" : "What the plan will hold"}
                    </h3>
                    {rows.length === 0 && (
                      <p className="text-body text-muted-foreground">
                        Nothing was read for this plan.
                      </p>
                    )}
                    <ul className="divide-y rounded-md border">
                      {rows.map((r) => {
                        const on = isOn(r.field, r.overwrites);
                        const key = `${index}:${r.field}`;
                        return (
                          <li key={r.field} className="flex items-start gap-3 p-2">
                            {mode === "editor" && (
                              <Checkbox
                                className="mt-1"
                                aria-label={`Apply ${r.label}`}
                                checked={on}
                                onCheckedChange={(v) =>
                                  r.overwrites
                                    ? setTicked((t) => ({ ...t, [key]: v === true }))
                                    : setUnticked((t) => ({ ...t, [key]: v !== true }))
                                }
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-meta text-muted-foreground">{r.label}</span>
                                {r.typed ? (
                                  <Badge variant="outline">You</Badge>
                                ) : (
                                  <HoverHint content={`"${r.quote}"`} heading="From your text">
                                    <Badge variant="outline" tabIndex={0}>
                                      AI
                                    </Badge>
                                  </HoverHint>
                                )}
                                {r.overwrites && (
                                  <span className={WARN}>replaces what you wrote</span>
                                )}
                              </div>
                              {mode === "editor" && r.current && (
                                <p className="text-meta text-muted-foreground line-through">
                                  {r.current}
                                </p>
                              )}
                              <p className="break-words text-body">{r.next}</p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </div>
              )
            )}
            {error && (
              <p role="alert" className="text-meta text-danger-text">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t pt-3">
            {stage === "review" && (
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  setData(null);
                  setDrafts([]);
                }}
              >
                Edit text
              </Button>
            )}
            <Button variant="outline" onClick={() => void close()}>
              Cancel
            </Button>
            {stage === "text" ? (
              <Button disabled={busy || text.trim().length < 10} onClick={() => void structure()}>
                {busy ? "Reading…" : "Structure plan (⌘↵)"}
              </Button>
            ) : (
              <Button disabled={busy || !draft} onClick={() => void apply()}>
                {mode === "editor"
                  ? "Apply to plan (⌘↵)"
                  : `Create ${drafts.filter((d) => d.asset).length || ""} plans`}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function QuestionCard({
  q,
  assets,
  value,
  onChange,
  onAnswer,
  onKeep,
  onEnter,
}: {
  q: AssistQuestion;
  assets: string[];
  value: string;
  onChange: (v: string) => void;
  onAnswer: (v: string) => void;
  onKeep: () => void;
  onEnter: () => void;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-body">
        <span className="mr-2 text-meta text-muted-foreground">{q.id}</span>
        {q.text}
      </p>
      {q.kind === "confirm" ? (
        <Button size="sm" variant="outline" onClick={onKeep}>
          Keep as is
        </Button>
      ) : q.kind === "direction" ? (
        <div className="flex gap-1.5">
          <Chip onClick={() => onAnswer("long")}>Long</Chip>
          <Chip onClick={() => onAnswer("short")}>Short</Chip>
        </div>
      ) : (
        <>
          {q.kind === "asset" && (
            <div className="flex flex-wrap gap-1.5">
              {assets.slice(0, 16).map((a) => (
                <Chip key={a} onClick={() => onAnswer(a)}>
                  {a}
                </Chip>
              ))}
            </div>
          )}
          <Input
            aria-label={q.text}
            inputMode={q.kind === "number" ? "decimal" : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                e.preventDefault();
                onEnter();
              }
            }}
            placeholder={
              q.kind === "number" ? "Price" : q.kind === "asset" ? "Or type a name" : "Short answer"
            }
          />
        </>
      )}
    </div>
  );
}
