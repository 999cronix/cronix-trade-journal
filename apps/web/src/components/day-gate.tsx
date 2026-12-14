"use client";

import { useState } from "react";
import Link from "next/link";
import { OctagonX, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { executeLocked, isPrepared, riskForDay } from "@/lib/inline-review";
import { useApi } from "@/lib/use-api";
import { useRulebook } from "@/lib/use-rulebook";

interface TodayRoutine {
  routine: {
    stateBefore: string;
    clarity: string;
    bias: string;
    levels: string;
    scenarios: string;
  };
  today: string;
}

const NOTE =
  "flex items-start gap-2 rounded-lg border border-warn-border bg-warn-bg p-3 text-body text-warn-text";

/**
 * What today's state and context decide at the moment of executing (WB-20, WB-21): Execute is
 * locked until both are set, "unclear" means stay flat unless you override, a weak state shows
 * its hint but never blocks, and a day without a written plan gets a soft note.
 */
export function useDayGate() {
  const { data } = useApi<TodayRoutine>("/api/journal/today/routine");
  const { data: rulebook } = useRulebook();
  const [override, setOverride] = useState(false);
  if (!data) return { locked: false, node: null };
  const { routine, today } = data;
  const missing = executeLocked(routine, true);
  const flat = routine.clarity === "unclear" && !override;
  const guidance = rulebook
    ? riskForDay(rulebook.rulebook, routine.stateBefore, routine.clarity)
    : null;
  const node = (
    <div className="w-full space-y-2 empty:hidden">
      {missing && (
        <p role="alert" className={NOTE}>
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Execute is locked until today&apos;s state and context are set.{" "}
            <Link href={`/journal/${today}`} className="underline underline-offset-4">
              Set State and Context today
            </Link>
          </span>
        </p>
      )}
      {!missing && flat && (
        <p role="alert" className={NOTE}>
          <OctagonX aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="flex flex-wrap items-center gap-2">
            You decided to stay flat today.
            <Button type="button" size="sm" variant="outline" onClick={() => setOverride(true)}>
              Override
            </Button>
          </span>
        </p>
      )}
      {!missing && guidance?.hint && <p className="text-meta text-warn-text">{guidance.hint}</p>}
      {!missing && guidance?.kind === "reduced" && (
        <p className="text-meta text-muted-foreground">
          Context is mixed: risk today {guidance.pct}% per trade.
        </p>
      )}
      {!isPrepared(routine) && (
        <p className="text-meta text-muted-foreground">
          No written plan today.{" "}
          <Link href={`/journal/${today}`} className="text-link underline-offset-4 hover:underline">
            Write it
          </Link>
        </p>
      )}
    </div>
  );
  return { locked: missing || flat, node };
}
