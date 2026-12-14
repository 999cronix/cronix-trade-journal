"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OptionSelect } from "@/components/ui/option-select";
import { STEP_ACTIONS, type PlanStep, type StepAction } from "@/lib/plan-lists";
import { NumInput } from "./targets-editor";

export const ACTION_LABEL: Record<StepAction, string> = {
  move_sl: "Move SL",
  break_even: "Break-even",
  partial: "Partial",
  trail: "Trail",
  close: "Close",
  add_allowed: "Add allowed after profit of (R)",
  forced_exit: "Forced exit if",
  note: "Note",
};

/** One-click starting rows (WB-11); all optional. */
const SUGGESTIONS: { label: string; step: PlanStep }[] = [
  { label: "TP1: Partial 50%", step: { when: "TP1 hit", action: "partial", pct: 50 } },
  { label: "Break-even after TP1", step: { when: "After TP1", action: "break_even" } },
  { label: "Trail by structure", step: { when: "Structure forms", action: "trail" } },
];

/** Management steps in the order the trader wants: free-text trigger, action, optional price or %. */
export function StepsEditor({
  value,
  onChange,
}: {
  value: PlanStep[];
  onChange: (steps: PlanStep[]) => void;
}) {
  const update = (i: number, change: Partial<PlanStep>) =>
    onChange(value.map((s, j) => (j === i ? { ...s, ...change } : s)));
  const move = (i: number, by: number) => {
    const to = i + by;
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const a = next[i],
      b = next[to];
    if (!a || !b) return;
    next[i] = b;
    next[to] = a;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {value.length === 0 && (
        <p className="text-body text-muted-foreground">
          No steps yet. Example: when TP1 is hit, break even.
        </p>
      )}
      {value.map((s, i) => (
        <div
          key={i}
          className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[1.5fr_1fr_0.8fr_0.6fr_1fr_auto] sm:items-center"
        >
          <input
            aria-label={`Step ${i + 1} when`}
            placeholder="When… (e.g. TP1 hit, 15m closes below X)"
            value={s.when}
            onChange={(e) => update(i, { when: e.target.value })}
            className="h-9 w-full rounded-md border bg-background px-2 text-body"
          />
          <OptionSelect
            aria-label={`Step ${i + 1} action`}
            className="h-9 w-full"
            value={s.action}
            onValueChange={(action) => update(i, { action: action as StepAction })}
          >
            {STEP_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </OptionSelect>
          {s.action === "add_allowed" ? (
            <NumInput
              aria-label={`Step ${i + 1} profit in R`}
              placeholder="Profit R"
              value={s.r}
              onChange={(r) => update(i, { r: r !== undefined && r >= 0 ? r : undefined })}
            />
          ) : (
            <NumInput
              aria-label={`Step ${i + 1} price`}
              placeholder="Price"
              value={s.price}
              onChange={(price) => update(i, { price })}
            />
          )}
          <NumInput
            aria-label={`Step ${i + 1} percent`}
            placeholder="%"
            value={s.pct}
            onChange={(pct) => update(i, { pct })}
          />
          <input
            aria-label={`Step ${i + 1} note`}
            placeholder="Note"
            value={s.note ?? ""}
            onChange={(e) => update(i, { note: e.target.value })}
            className="h-9 w-full rounded-md border bg-background px-2 text-body"
          />
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Move step ${i + 1} up`}
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Move step ${i + 1} down`}
              disabled={i === value.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Remove step ${i + 1}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onChange([...value, { when: "", action: "note" }])}
        >
          <Plus /> Add step
        </Button>
        {SUGGESTIONS.map((x) => (
          <Button
            key={x.label}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange([...value, { ...x.step }])}
          >
            {x.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
