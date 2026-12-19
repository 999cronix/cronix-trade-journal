"use client";

import { OctagonX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { mindGate, mindQuestions, mindVersion, noReason, type OpenContext } from "@/lib/plan-mind";
import { useRulebook } from "@/lib/use-rulebook";
import { YesNo } from "./yes-no";

/**
 * The entry gate (WB-16): Yes/No questions right before the click. A No means no trade; the way
 * past it is "Skip this trade" or a written skip reason. Old free-text answers show as a hint.
 */
export function MindQuestions({
  mind,
  mindSkip,
  open,
  onChange,
  onSkipTrade,
}: {
  mind: Record<string, string>;
  mindSkip: string;
  /** Set while positions are open: adds the open-risk question (WB-04). */
  open?: OpenContext;
  onChange: (next: { mind: Record<string, string>; mindSkip: string }) => void;
  /** Cancels the plan with the denied question as the reason. */
  onSkipTrade?: (reason: string) => void;
}) {
  // the risk question names the cap from the rulebook (WB-01)
  const { data } = useRulebook();
  const questions = mindQuestions(data?.rulebook.maxRiskPct, open);
  const legacy = mindVersion(mind) === 1;
  const gate = mindGate({ mind, mindSkip: "" }, { openPositions: Boolean(open?.count) });
  const answered = questions.length - gate.open.length;
  const denied = questions.filter((q) => gate.no.includes(q.id));

  const answer = (id: string, yes: boolean) =>
    // the first Yes/No on an old plan starts the new answers; the old text is not carried over
    onChange({
      mind: { ...(legacy ? {} : mind), v: "2", [id]: yes ? "yes" : "no" },
      mindSkip,
    });

  return (
    <div className="space-y-3">
      <p className="text-meta text-muted-foreground">
        Defend the space between candle and click: urgency to act right now is not information (036
        p. 10, 13).
      </p>
      <p className="text-meta text-muted-foreground">
        {answered} / {questions.length} answered. One No means no trade. Execute stays locked until
        every answer is Yes or you skip with a reason.
      </p>
      <ul className="space-y-1">
        {questions.map((q) => (
          <li key={q.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5">
            <div className="min-w-0 text-body">
              {q.text}
              {legacy && (mind[q.id] ?? "").trim() !== "" && (
                <p className="text-meta text-muted-foreground">Earlier answer: {mind[q.id]}</p>
              )}
            </div>
            <YesNo
              label={q.text}
              value={
                legacy
                  ? undefined
                  : mind[q.id] === "yes"
                    ? true
                    : mind[q.id] === "no"
                      ? false
                      : undefined
              }
              onChange={(yes) => answer(q.id, yes)}
            />
          </li>
        ))}
      </ul>
      {denied.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warn-border bg-warn-bg p-3 text-body text-warn-text"
        >
          <OctagonX aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            No trade: {denied.map((q) => noReason(q.id)).join("; ")}.
          </span>
          {onSkipTrade && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onSkipTrade(denied.map((q) => noReason(q.id)).join("; "))}
            >
              Skip this trade
            </Button>
          )}
        </div>
      )}
      <details open={mindSkip !== ""} className="rounded-lg border p-2">
        <summary className="-my-1 cursor-pointer py-2 text-meta text-muted-foreground">
          Skip with reason
        </summary>
        <Textarea
          className="mt-2"
          rows={2}
          aria-label="Skip reason"
          placeholder="Why you take it anyway, or why the questions do not apply"
          value={mindSkip}
          onChange={(e) => onChange({ mind, mindSkip: e.target.value })}
        />
      </details>
    </div>
  );
}
