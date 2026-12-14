import { Check, CheckCheck, SkipForward } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LearnView } from "./types";

const STATUS = { open: "Open", done: "Done", understood: "Understood", skipped: "Skipped" };
const ICON = { done: Check, understood: CheckCheck, skipped: SkipForward } as const;

/** One quiet line per week. No percentage, no bar, no heatmap, no streak, no colour scale. */
export function ProgressList({ weeks }: { weeks: LearnView["weeks"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Progress</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {weeks.map((w) => (
            <li key={w.id}>
              <details className="py-2">
                <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-x-4 rounded-sm text-body focus-ring">
                  <span>
                    Week {Number(w.id.slice(1))} · {w.title}
                  </span>
                  <span className="text-meta text-muted-foreground">{w.label}</span>
                </summary>
                <ul className="mt-2 space-y-1 pl-4">
                  {w.units.map((u) => (
                    <li key={u.id} className="flex justify-between gap-4 text-meta">
                      <span>{u.title}</span>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        {u.status !== "open" &&
                          (() => {
                            const Icon = ICON[u.status];
                            return <Icon aria-hidden="true" className="size-4" />;
                          })()}
                        {STATUS[u.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
