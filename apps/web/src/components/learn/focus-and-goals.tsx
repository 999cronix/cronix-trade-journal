"use client";

import { useState, type ReactNode } from "react";
import { MonetaryField } from "@/components/privacy";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/ui/use-confirm";
import { fieldClass } from "@/components/filter-fields";
import {
  CONCEPT_DAYS,
  reviewDue,
  switchNeedsConfirm,
  type ForwardJournal,
  type GoalRange,
  type LearnFocus,
  type LearningItem,
} from "@/lib/learn";
import type { LearnAct } from "./types";

// WB-38 and WB-39: two folded, private cards. No score, no percentages.

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function Folded({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-lg border border-border bg-card">
      <summary className="cursor-pointer rounded-lg p-4 text-title focus-ring">{title}</summary>
      <div className="max-w-[68ch] space-y-4 p-4 pt-0">{children}</div>
    </details>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 text-meta text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

export function ActiveConceptCard({
  focus,
  today,
  act,
  busy,
}: {
  focus: LearnFocus;
  today: string;
  act: LearnAct;
  busy: boolean;
}) {
  const [draft, setDraft] = useState(focus);
  const [title, setTitle] = useState("");
  const { ask, dialog } = useConfirm();
  const active = draft.activeConcept;

  const save = (next: LearnFocus) => {
    setDraft(next);
    return act({ action: "focus", focus: next });
  };
  const setConcept = async () => {
    if (
      switchNeedsConfirm(active, today) &&
      !(await ask({
        title: `Switch active concept before ${active!.days} days?`,
        description: `“${active!.title}” started on ${active!.startedOn}.`,
        confirm: "Switch",
      }))
    )
      return;
    const activeConcept = { title: title.trim(), startedOn: today, days: CONCEPT_DAYS, note: "" };
    if (await save({ ...draft, activeConcept })) setTitle("");
  };
  const setItem = (id: string, change: Partial<LearningItem>) =>
    setDraft({ ...draft, items: draft.items.map((i) => (i.id === id ? { ...i, ...change } : i)) });
  const count = (value: string) => Math.min(10_000, Math.max(0, Math.round(Number(value)) || 0));

  return (
    <Folded title="Active concept & books">
      {active ? (
        <div className="space-y-2">
          <p className="text-body">
            <span className="font-semibold">{active.title}</span> since {active.startedOn},{" "}
            {active.days} days.
          </p>
          <Textarea
            aria-label="Note on the active concept"
            placeholder="What you practise with it"
            value={active.note}
            maxLength={2000}
            onChange={(e) =>
              setDraft({ ...draft, activeConcept: { ...active, note: e.target.value } })
            }
          />
        </div>
      ) : (
        <p className="text-body text-muted-foreground">One concept at a time.</p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Labelled label={active ? "Next concept" : "Concept"}>
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </Labelled>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || !title.trim()}
          onClick={() => void setConcept()}
        >
          Set concept
        </Button>
      </div>

      <ul className="space-y-3">
        {draft.items.map((item) => (
          <li key={item.id} className="space-y-2 rounded-lg border border-border p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_7rem_5rem_5rem]">
              <Labelled label="Title">
                <Input
                  value={item.title}
                  maxLength={200}
                  onChange={(e) => setItem(item.id, { title: e.target.value })}
                />
              </Labelled>
              <Labelled label="Kind">
                <OptionSelect
                  className={fieldClass}
                  value={item.kind}
                  onValueChange={(kind) => setItem(item.id, { kind: kind as LearningItem["kind"] })}
                >
                  <option value="book">Book</option>
                  <option value="series">Series</option>
                </OptionSelect>
              </Labelled>
              <Labelled label="Parts done">
                <Input
                  type="number"
                  min={0}
                  value={item.doneParts}
                  onChange={(e) =>
                    setItem(item.id, {
                      doneParts: Math.min(count(e.target.value), item.totalParts),
                    })
                  }
                />
              </Labelled>
              <Labelled label="Of">
                <Input
                  type="number"
                  min={0}
                  value={item.totalParts}
                  onChange={(e) => {
                    const totalParts = count(e.target.value);
                    setItem(item.id, {
                      totalParts,
                      doneParts: Math.min(item.doneParts, totalParts),
                    });
                  }}
                />
              </Labelled>
            </div>
            <Textarea
              aria-label="Takeaway"
              placeholder="The one takeaway"
              value={item.takeaway}
              maxLength={2000}
              onChange={(e) => setItem(item.id, { takeaway: e.target.value })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (
                  await ask({
                    title: `Remove “${item.title || "this entry"}”?`,
                    confirm: "Remove",
                  })
                )
                  void save({ ...draft, items: draft.items.filter((i) => i.id !== item.id) });
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            setDraft({
              ...draft,
              items: [
                ...draft.items,
                { id: newId(), kind: "book", title: "", doneParts: 0, totalParts: 0, takeaway: "" },
              ],
            })
          }
        >
          Add book or series
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || draft.items.some((i) => !i.title.trim())}
          onClick={() => void save(draft)}
        >
          Save
        </Button>
      </div>
      {dialog}
    </Folded>
  );
}

function Range({
  title,
  range,
  today,
  onChange,
  onSave,
}: {
  title: string;
  range: GoalRange;
  today: string;
  onChange: (next: GoalRange) => void;
  /** Crossing off is saved at once. */
  onSave: (next: GoalRange) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-body font-semibold">{title}</legend>
      <div className="grid gap-1 text-meta text-muted-foreground">
        Economic
        <MonetaryField>
          <Textarea
            aria-label={`${title}: Economic`}
            value={range.economic}
            maxLength={2000}
            onChange={(e) => onChange({ ...range, economic: e.target.value })}
          />
        </MonetaryField>
      </div>
      <p className="text-meta text-muted-foreground">Things</p>
      <ul className="space-y-1">
        {range.things.map((thing) => {
          const set = (change: Partial<typeof thing>) => ({
            ...range,
            things: range.things.map((t) => (t.id === thing.id ? { ...t, ...change } : t)),
          });
          return (
            <li key={thing.id} className="flex items-center gap-2">
              <Checkbox
                aria-label={`Cross off ${thing.text || "entry"}`}
                checked={thing.crossedOffAt !== null}
                onCheckedChange={(v) => onSave(set({ crossedOffAt: v === true ? today : null }))}
              />
              <Input
                aria-label="Thing"
                className={thing.crossedOffAt ? "text-muted-foreground line-through" : undefined}
                value={thing.text}
                maxLength={300}
                onChange={(e) => onChange(set({ text: e.target.value }))}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onChange({ ...range, things: range.things.filter((t) => t.id !== thing.id) })
                }
              >
                Remove
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() =>
          onChange({
            ...range,
            things: [...range.things, { id: newId(), text: "", crossedOffAt: null }],
          })
        }
      >
        Add thing
      </Button>
      <Labelled label="Who I want to become">
        <Textarea
          value={range.become}
          maxLength={2000}
          onChange={(e) => onChange({ ...range, become: e.target.value })}
        />
      </Labelled>
    </fieldset>
  );
}

export function ForwardJournalCard({
  journal,
  today,
  act,
  busy,
}: {
  journal: ForwardJournal;
  today: string;
  act: LearnAct;
  busy: boolean;
}) {
  const [draft, setDraft] = useState(journal);
  const save = (next: ForwardJournal) => {
    // the 90 days count from the first save
    const dated = { ...next, lastReviewedOn: next.lastReviewedOn ?? today };
    setDraft(dated);
    void act({ action: "forwardJournal", journal: dated });
  };
  const reason = (key: keyof ForwardJournal["reasons"], label: string) => (
    <Labelled label={label}>
      <Textarea
        value={draft.reasons[key]}
        maxLength={2000}
        onChange={(e) =>
          setDraft({ ...draft, reasons: { ...draft.reasons, [key]: e.target.value } })
        }
      />
    </Labelled>
  );
  const range = (key: "shortRange" | "longRange", title: string) => (
    <Range
      title={title}
      range={draft[key]}
      today={today}
      onChange={(next) => setDraft({ ...draft, [key]: next })}
      onSave={(next) => save({ ...draft, [key]: next })}
    />
  );
  return (
    <Folded title="My reasons & goals">
      <p className="text-body text-muted-foreground">
        Write your goals by hand on physical paper first — the pen moves at the speed of conviction
        (031 p. 13). Keep your summary here to review every 90 days.
      </p>
      {reviewDue(draft.lastReviewedOn, today) && (
        <p className="text-body text-warn-text">
          Last read on {draft.lastReviewedOn}. Time to read your goals back.
        </p>
      )}
      {reason("personal", "Personal reasons")}
      {reason("forOthers", "For others")}
      {reason("honestSmall", "The small honest one")}
      <div className="grid gap-1 text-meta text-muted-foreground">
        How much is enough?
        <MonetaryField>
          <Input
            aria-label="Enough number"
            value={draft.enoughNumber}
            maxLength={100}
            onChange={(e) => setDraft({ ...draft, enoughNumber: e.target.value })}
          />
        </MonetaryField>
      </div>
      <Labelled label="What it is for">
        <Textarea
          value={draft.enoughPurpose}
          maxLength={2000}
          onChange={(e) => setDraft({ ...draft, enoughPurpose: e.target.value })}
        />
      </Labelled>
      {range("shortRange", "Writing Forward: this month and quarter")}
      {range("longRange", "Writing Forward: 5, 10, 30 years")}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => save(draft)}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => save({ ...draft, lastReviewedOn: today })}
        >
          I read them back today
        </Button>
        {draft.lastReviewedOn && (
          <span className="text-meta text-muted-foreground">Last read {draft.lastReviewedOn}</span>
        )}
      </div>
    </Folded>
  );
}
