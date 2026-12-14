"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OptionSelect } from "@/components/ui/option-select";
import { useConfirm } from "@/components/ui/use-confirm";
import { Field, fieldClass } from "@/components/filter-fields";
import { postJson, useApi } from "@/lib/use-api";
import { scheduledRules, type Routine, type RoutineCheck } from "@/lib/progress";

const STAGES = ["Before trading", "During trading", "After trading"];

/**
 * The old daily routines (tables progress_rules and progress_checks, unchanged), kept folded at
 * the end of the Learn page until the day page carries them. Today only; no score, no heatmap.
 */
export function Routines() {
  const { data, error, refresh } = useApi<{
    rules: Routine[];
    checks: RoutineCheck[];
    today: string;
  }>("/api/workspace/progress");
  const [open, setOpen] = useState(false),
    [title, setTitle] = useState(""),
    [stage, setStage] = useState(STAGES[0]!),
    [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false);
  const { ask, dialog } = useConfirm();
  const today = data?.today ?? "";
  const rules = data ? scheduledRules(data.rules, today) : [];

  async function act(body: unknown, method: "POST" | "DELETE" = "POST") {
    setBusy(true);
    try {
      await postJson("/api/workspace/progress", body, method);
      setFailure("");
      refresh();
      return true;
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <details className="rounded-lg border border-border bg-card">
        <summary className="cursor-pointer rounded-lg p-4 text-title focus-ring">
          Daily routines
        </summary>
        <div className="space-y-4 p-4 pt-0">
          <p className="max-w-[65ch] text-body text-muted-foreground">
            Routines are tracked independently of trade filters and profit. They move to the day
            page later.
          </p>
          {(error || failure) && (
            <p role="alert" className="text-body text-danger-text">
              {error || failure}
            </p>
          )}
          <Button size="sm" onClick={() => setOpen(true)}>
            Add routine
          </Button>
          <div className="grid gap-4 xl:grid-cols-3">
            {STAGES.map((s) => (
              <Card key={s}>
                <CardHeader>
                  <CardTitle>{s}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {rules
                    .filter((r) => r.stage === s)
                    .map((r) => (
                      <div key={r.id} className="flex items-start justify-between gap-2">
                        <label className="flex items-start gap-3 text-body">
                          <Checkbox
                            className="mt-1"
                            checked={
                              data?.checks.some(
                                (c) => c.ruleId === r.id && c.date === today && c.done,
                              ) ?? false
                            }
                            disabled={busy}
                            onCheckedChange={(checked) =>
                              void act({ ruleId: r.id, date: today, done: checked === true })
                            }
                          />
                          {r.title}
                        </label>
                        {!r.archivedAt && (
                          <button
                            className="text-meta text-muted-foreground underline"
                            onClick={async () => {
                              if (
                                await ask({
                                  title: `Archive “${r.title}”? Previous days are preserved.`,
                                  confirm: "Archive",
                                })
                              )
                                void act({ id: r.id }, "DELETE");
                            }}
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    ))}
                  {!rules.some((r) => r.stage === s) && (
                    <p className="text-meta text-muted-foreground">No routines scheduled.</p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </details>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a daily routine</DialogTitle>
          </DialogHeader>
          <Field label="Routine">
            <input
              className={fieldClass}
              value={title}
              placeholder="Review the economic calendar"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="When">
            <OptionSelect
              className={fieldClass}
              value={stage}
              onValueChange={(next) => setStage(next)}
            >
              {STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </OptionSelect>
          </Field>
          <div className="flex flex-wrap gap-3">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => (
              <label key={day} className="flex items-center gap-1 text-meta">
                <Checkbox
                  checked={weekdays.includes(i)}
                  onCheckedChange={(checked) =>
                    setWeekdays(
                      checked === true ? [...weekdays, i] : weekdays.filter((n) => n !== i),
                    )
                  }
                />
                {day}
              </label>
            ))}
          </div>
          {failure && (
            <p role="alert" className="text-meta text-danger-text">
              {failure}
            </p>
          )}
          <Button
            disabled={!title.trim() || !weekdays.length || busy}
            onClick={async () => {
              if (await act({ title, stage, weekdays })) {
                setOpen(false);
                setTitle("");
              }
            }}
          >
            Add routine
          </Button>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
