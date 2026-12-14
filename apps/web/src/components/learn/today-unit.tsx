"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LearnAct, UnitView } from "./types";

const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export const unitLabel = (unit: UnitView["unit"]) =>
  `Week ${Number(unit.week.slice(1))} · ${unit.kind === "block" ? "Week block" : DAYS[unit.day ?? 0]}`;

function Question({ q, a, source }: { q: string; a: string; source: string }) {
  const [shown, setShown] = useState(false);
  return (
    <li className="space-y-2">
      <p className="text-body">{q}</p>
      {shown ? (
        <div className="space-y-1">
          <p className="text-body">{a}</p>
          <p className="text-meta text-muted-foreground">{source}</p>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setShown(true)}>
          Show answer
        </Button>
      )}
    </li>
  );
}

export function TodayUnit({
  view,
  act,
  busy,
}: {
  view: UnitView | null;
  act: LearnAct;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!view)
    return (
      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s unit</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-body text-muted-foreground">Nothing open. All units are marked.</p>
        </CardContent>
      </Card>
    );
  const { unit } = view;
  return (
    <Card>
      <CardHeader>
        <p className="text-meta text-muted-foreground">Today&apos;s unit</p>
        <CardTitle>{unit.title}</CardTitle>
        <p className="text-meta text-muted-foreground">
          {unitLabel(unit)} · {unit.minutes} min
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="max-w-[65ch] text-body text-muted-foreground">{unit.goal}</p>
        {!open && (
          <Button variant="outline" aria-expanded={false} onClick={() => setOpen(true)}>
            Open
          </Button>
        )}
        {open && (
          <div className="space-y-4">
            <section aria-labelledby="core-idea" className="space-y-1">
              <h3 id="core-idea" className="text-meta text-muted-foreground">
                Core idea · {unit.coreIdea.by === "SA" ? "Stefan said" : "The PDF says"}
              </h3>
              <p className="max-w-[65ch] text-read">{unit.coreIdea.text}</p>
            </section>
            <section aria-labelledby="sources" className="space-y-1">
              <h3 id="sources" className="text-meta text-muted-foreground">
                Sources
              </h3>
              <ul className="space-y-1 text-meta">
                {unit.sources.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </section>
            {unit.cards.length > 0 && (
              <section aria-labelledby="questions" className="space-y-2">
                <h3 id="questions" className="text-meta text-muted-foreground">
                  Questions
                </h3>
                <ul className="max-w-[65ch] space-y-4">
                  {unit.cards.map((c) => (
                    <Question key={c.id} q={c.q} a={c.a} source={c.source} />
                  ))}
                </ul>
              </section>
            )}
            {unit.kind === "block" && (
              <p className="text-meta text-muted-foreground">
                The exercises of this block are in This week&apos;s block below.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => void act({ action: "done", unitId: unit.id })}>
                Mark as done
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void act({ action: "skip", unitId: unit.id })}
              >
                Skip unit
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
