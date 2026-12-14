"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { replayCountError } from "@/lib/learn";
import { TeachBackField } from "./teach-back-field";
import type { LearnAct, UnitView } from "./types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const KIND_LABEL = {
  replay: "Replay",
  journal: "Journal task",
  reflection: "Reflection",
  teachback: "Teach-back",
};

function ReplayCheck({ view, act, busy }: { view: UnitView; act: LearnAct; busy: boolean }) {
  const { replayHits, replayTotal } = view.state;
  const [hits, setHits] = useState(replayHits === null ? "" : String(replayHits));
  const [total, setTotal] = useState(replayTotal === null ? "" : String(replayTotal));
  const filled = hits !== "" && total !== "";
  const problem = filled ? replayCountError(Number(hits), Number(total)) : null;
  return (
    <fieldset className="space-y-2">
      <legend className="text-meta text-muted-foreground">Replay check: correct / total</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="number"
          aria-label="Replay situations correct"
          className="w-24"
          inputMode="numeric"
          value={hits}
          onChange={(e) => setHits(e.target.value)}
        />
        <span aria-hidden="true">/</span>
        <Input
          type="number"
          aria-label="Replay situations total"
          className="w-24"
          inputMode="numeric"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !filled || problem !== null}
          onClick={() =>
            void act({
              action: "save",
              unitId: view.unit.id,
              replayHits: Number(hits),
              replayTotal: Number(total),
            })
          }
        >
          Save count
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-meta text-danger-text">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

export function WeekBlock({
  view,
  blockWeekday,
  today,
  act,
  busy,
}: {
  view: UnitView | null;
  blockWeekday: number;
  today: string;
  act: LearnAct;
  busy: boolean;
}) {
  if (!view) return null;
  const { unit, state } = view;
  const toggle = (index: number, done: boolean) =>
    act({
      action: "save",
      unitId: unit.id,
      exercises: { ...state.exercises, [String(index)]: done },
    });
  return (
    <Card>
      <CardHeader>
        <p className="text-meta text-muted-foreground">This week&apos;s block</p>
        <CardTitle>{unit.title}</CardTitle>
        <p className="text-meta text-muted-foreground">{unit.minutes} min planned</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="max-w-[65ch] space-y-4">
          {unit.exercises.map((e, i) => (
            <li key={`${e.type}-${i}`} className="space-y-2">
              <label className="flex items-start gap-3 text-body">
                <Checkbox
                  className="mt-1"
                  checked={state.exercises[String(i)] === true}
                  disabled={busy}
                  onCheckedChange={(checked) => void toggle(i, checked === true)}
                />
                <span>
                  <span className="text-meta text-muted-foreground">
                    {KIND_LABEL[e.type]} · Done
                  </span>
                  <br />
                  {e.prompt}
                </span>
              </label>
              {e.type === "replay" && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/backtest?symbol=${e.symbols[0]}&unit=${unit.id}`}>
                    Practice in Replay
                  </Link>
                </Button>
              )}
              {e.type === "journal" && (
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/journal/${today}`}>Open today&apos;s journal</Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
        {unit.v3 && (
          <ReplayCheck
            key={`${state.replayHits}/${state.replayTotal}`}
            view={view}
            act={act}
            busy={busy}
          />
        )}
        <TeachBackField
          key={state.teachBack}
          unitId={unit.id}
          saved={state.teachBack}
          act={act}
          busy={busy}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <label htmlFor="block-day" className="text-meta text-muted-foreground">
            Block day
          </label>
          <OptionSelect
            id="block-day"
            className="h-9 w-40 rounded-md border bg-background px-2 text-body"
            value={String(blockWeekday)}
            onValueChange={(next) => void act({ action: "blockDay", day: Number(next) })}
          >
            {ORDER.map((d) => (
              <option key={d} value={String(d)}>
                {WEEKDAYS[d]}
              </option>
            ))}
          </OptionSelect>
        </div>
      </CardContent>
    </Card>
  );
}
