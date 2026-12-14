"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { PlanStatus } from "@/lib/trade-plan";

export type OutcomeStatus = Extract<PlanStatus, "not_triggered" | "missed" | "cancelled">;

/** Each way a plan can end without a trade asks its own question and offers its own answers. */
const COPY: Record<
  OutcomeStatus,
  { title: string; prompt: string; save: string; reasons: string[] }
> = {
  not_triggered: {
    title: "Not triggered",
    prompt: "What happened to the setup? Nothing was missed: price did not give the entry.",
    save: "Save as not triggered",
    reasons: [
      "Price never reached the entry",
      "Invalidated before the entry",
      "News or event changed the picture",
      "The plan was no longer valid",
    ],
  },
  missed: {
    title: "Missed",
    prompt: "Price gave the entry and you did not take it. What stopped you, and what changes?",
    save: "Save as missed",
    reasons: [
      "Hesitated",
      "Was not at the screen",
      "Doubted the setup",
      "Entered too late, did not chase",
      "Risk limit reached",
    ],
  },
  cancelled: {
    title: "Drop plan",
    prompt: "Why do you drop the plan before it triggered?",
    save: "Drop plan",
    reasons: ["Changed my mind", "Setup no longer fits", "Replaced by a better plan", "Too risky"],
  },
};

/** Asks for the reason a plan did not trade. A reason (a quick pick or your words) is required. */
export function OutcomeDialog({
  status,
  onClose,
  onConfirm,
}: {
  status: OutcomeStatus;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const copy = COPY[status];
  const [pick, setPick] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reason = [pick, detail.trim()].filter(Boolean).join(": ");

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm(reason);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the reason. Try again.");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.prompt}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {copy.reasons.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={pick === r}
              onClick={() => setPick(pick === r ? "" : r)}
              className={cn(
                "rounded-md border px-3 py-1 text-meta transition-colors",
                pick === r
                  ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <Textarea
          rows={3}
          aria-label="Details"
          placeholder="In your own words (optional if you picked a reason)"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-meta text-loss-text">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {!reason && (
            <span className="mr-auto text-meta text-muted-foreground">
              Pick a reason or write your own.
            </span>
          )}
          <Button disabled={busy || !reason} onClick={() => void save()}>
            {copy.save}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
