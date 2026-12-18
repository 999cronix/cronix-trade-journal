"use client";

import { useState } from "react";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { AdherenceReport } from "@/components/adherence-report";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { Textarea } from "@/components/ui/textarea";
import {
  PlaybookExpectancyBlock,
  type PlaybookExpectancy,
  type PlaybookReference,
} from "@/components/playbook-expectancy";
import {
  DIRECTIONS,
  SAMPLE_PROOF_MIN,
  completenessOf,
  type PlaybookDirection,
} from "@/lib/playbook-templates";

export interface PlaybookRecord {
  id: string;
  name: string;
  description: string;
  rules: string[];
  prerequisites: string[];
  triggers: string[];
  mistakes: string[];
  direction: PlaybookDirection;
  marketRegime: string;
  entryRule: string;
  stopRule: string;
  targetsRule: string;
  managementRule: string;
  invalidation: string;
  source: string;
  repGoal: number;
  rulesChangedAt: string | null;
  isFocusSetup: boolean;
  tradeCount: number;
  cleanReps: number;
  backtestCount: number;
  expectancy: PlaybookExpectancy;
  references: PlaybookReference[];
}

/** Patch keys that change the rules themselves (the page asks first when the sample is small). */
export const RULE_PATCH_KEYS = [
  "rules",
  "prerequisites",
  "triggers",
  "entryRule",
  "stopRule",
  "targetsRule",
  "managementRule",
  "invalidation",
] as const;

type Values = {
  direction: PlaybookDirection;
  marketRegime: string;
  prerequisites: string[];
  triggers: string[];
  entryRule: string;
  stopRule: string;
  targetsRule: string;
  managementRule: string;
  invalidation: string;
  mistakes: string[];
  source: string;
  repGoal: number;
};

const valuesOf = (p: PlaybookRecord): Values => ({
  direction: p.direction,
  marketRegime: p.marketRegime,
  prerequisites: p.prerequisites,
  triggers: p.triggers,
  entryRule: p.entryRule,
  stopRule: p.stopRule,
  targetsRule: p.targetsRule,
  managementRule: p.managementRule,
  invalidation: p.invalidation,
  mistakes: p.mistakes,
  source: p.source,
  repGoal: p.repGoal,
});

const linesOf = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const NOT_NAMED = "not named in the source";

function Field({ label, value }: { label: string; value: string | string[] }) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return (
    <div className="space-y-1">
      <p className="text-meta text-muted-foreground">{label}</p>
      {list.length === 0 ? (
        <p className="text-body text-muted-foreground">{NOT_NAMED}</p>
      ) : Array.isArray(value) ? (
        <ol className="list-decimal space-y-1 pl-5 text-body">
          {value.map((item, index) => (
            <li key={index} className="break-words">
              {item}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-body break-words">{value}</p>
      )}
    </div>
  );
}

export function PlaybookCard({
  playbook,
  onSave,
  onDelete,
  confirmFirst,
}: {
  playbook: PlaybookRecord;
  /** Resolves true when the change was saved. The page owns the confirmation prompt. */
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
  onDelete: () => void;
  /** Asks the user before an overwrite (the page renders the dialog). */
  confirmFirst: (title: string, confirm: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(() => valuesOf(playbook));
  const base = valuesOf(playbook);
  const completeness = completenessOf(playbook);
  const tracking = playbook.tradeCount < SAMPLE_PROOF_MIN;

  /** Opening and cancelling both start from the saved values, never from an old draft. */
  const openEditor = () => {
    setDraft(valuesOf(playbook));
    setEditing(true);
  };
  const closeEditor = () => {
    setDraft(valuesOf(playbook));
    setEditing(false);
  };

  const save = async () => {
    const next = {
      ...draft,
      prerequisites: linesOf(draft.prerequisites.join("\n")),
      triggers: linesOf(draft.triggers.join("\n")),
      mistakes: linesOf(draft.mistakes.join("\n")),
    };
    // Send only what changed, so a typo fix does not count as a rule change.
    const patch = Object.fromEntries(
      Object.entries(next).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key as keyof Values]),
      ),
    );
    if (Object.keys(patch).length === 0) return setEditing(false);
    try {
      if (await onSave(patch)) setEditing(false);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };

  const useAsChecklist = async () => {
    const rules = [...playbook.prerequisites, ...playbook.triggers];
    if (JSON.stringify(rules) === JSON.stringify(playbook.rules)) return;
    if (
      playbook.rules.length > 0 &&
      !(await confirmFirst(
        `Replace the ${playbook.rules.length} checklist rules of "${playbook.name}" with its prerequisites and triggers?`,
        "Replace checklist",
      ))
    )
      return;
    try {
      await onSave({ rules });
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };

  const togglePin = async () => {
    try {
      await onSave({ isFocusSetup: !playbook.isFocusSetup });
      setError("");
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-foreground text-title font-semibold">{playbook.name}</CardTitle>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={playbook.isFocusSetup}
            onClick={togglePin}
            aria-label={playbook.isFocusSetup ? "Unpin focus setup" : "Pin as focus setup"}
          >
            {playbook.isFocusSetup ? <PinOff /> : <Pin />}
            {playbook.isFocusSetup ? "Focus" : "Pin"}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit playbook"
            className="h-7 w-7 text-muted-foreground"
            onClick={() => (editing ? closeEditor() : openEditor())}
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete playbook"
            className="h-7 w-7 text-muted-foreground hover:text-danger-text"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
          <span className="capitalize">{playbook.direction}</span>
          {playbook.marketRegime && <span>· {playbook.marketRegime}</span>}
          <Badge>
            Sample: {playbook.tradeCount}/{SAMPLE_PROOF_MIN}
            {tracking ? " · tracking, not proven" : ""}
          </Badge>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-meta text-muted-foreground tabular-nums">
            <span>
              Clean reps {playbook.cleanReps} / {playbook.repGoal} · Trades {playbook.tradeCount} ·
              Backtest {playbook.backtestCount}
            </span>
            <span>Completeness {completeness}/7</span>
          </div>
          <div className="h-1 overflow-hidden rounded-sm bg-muted" aria-hidden>
            <div
              className="h-full bg-foreground"
              style={{ width: `${(completeness / 7) * 100}%` }}
            />
          </div>
          {completeness < 5 && (
            <p className="text-meta text-muted-foreground">
              Two people could not decide the same from this card.
            </p>
          )}
          {playbook.rulesChangedAt && (
            <p className="text-meta text-muted-foreground">
              Rules last changed {playbook.rulesChangedAt.slice(0, 10)}
            </p>
          )}
        </div>

        <PlaybookExpectancyBlock
          expectancy={playbook.expectancy}
          references={playbook.references}
        />

        {editing ? (
          <div className="space-y-2">
            <Input
              type="number"
              min={1}
              max={10000}
              aria-label="Clean reps goal"
              placeholder="Clean reps goal"
              value={draft.repGoal}
              onChange={(event) => setDraft({ ...draft, repGoal: Number(event.target.value) })}
            />
            <OptionSelect
              aria-label="Direction"
              value={draft.direction}
              onValueChange={(next) => setDraft({ ...draft, direction: next as PlaybookDirection })}
            >
              {DIRECTIONS.map((direction) => (
                <option key={direction} value={direction}>
                  {direction}
                </option>
              ))}
            </OptionSelect>
            <Input
              aria-label="Market regime"
              placeholder="Market regime"
              value={draft.marketRegime}
              onChange={(event) => setDraft({ ...draft, marketRegime: event.target.value })}
            />
            <Textarea
              aria-label="Prerequisites, one per line"
              placeholder="Prerequisites, one per line"
              value={draft.prerequisites.join("\n")}
              onChange={(event) =>
                setDraft({ ...draft, prerequisites: event.target.value.split("\n") })
              }
            />
            <Textarea
              aria-label="Triggers in order, one per line"
              placeholder="Triggers in order, one per line"
              value={draft.triggers.join("\n")}
              onChange={(event) => setDraft({ ...draft, triggers: event.target.value.split("\n") })}
            />
            {(
              [
                ["entryRule", "Entry"],
                ["stopRule", "Stop"],
                ["targetsRule", "Targets"],
                ["managementRule", "Management"],
                ["invalidation", "Invalidation"],
                ["source", "Source"],
              ] as const
            ).map(([key, label]) => (
              <Input
                key={key}
                aria-label={label}
                placeholder={label}
                value={draft[key]}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
              />
            ))}
            <Textarea
              aria-label="Common mistakes, one per line"
              placeholder="Common mistakes, one per line"
              value={draft.mistakes.join("\n")}
              onChange={(event) => setDraft({ ...draft, mistakes: event.target.value.split("\n") })}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={save}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={closeEditor}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {playbook.description && (
              <p className="text-body text-muted-foreground">{playbook.description}</p>
            )}
            <Field label="Prerequisites" value={playbook.prerequisites} />
            <Field label="Triggers (in order)" value={playbook.triggers} />
            <Field label="Entry" value={playbook.entryRule} />
            <Field label="Stop" value={playbook.stopRule} />
            <Field label="Targets" value={playbook.targetsRule} />
            <Field label="Management" value={playbook.managementRule} />
            <Field label="Invalidation" value={playbook.invalidation} />
            <Field label="Common mistakes" value={playbook.mistakes} />
            <Field label="Source" value={playbook.source} />
            {playbook.rules.length > 0 && (
              <div className="space-y-1">
                <p className="text-meta text-muted-foreground">Checklist</p>
                <ul className="space-y-1 text-body">
                  {playbook.rules.map((rule, index) => (
                    <li key={index} className="flex min-w-0 gap-2 break-words">
                      <span className="text-muted-foreground">{index + 1}.</span>
                      {rule}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={useAsChecklist}>
              Use as checklist
            </Button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-meta text-danger-text">
            {error}
          </p>
        )}
        <AdherenceReport bookId={playbook.id} />
      </CardContent>
    </Card>
  );
}
