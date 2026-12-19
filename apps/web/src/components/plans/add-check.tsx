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
import { Input } from "@/components/ui/input";
import {
  ADD_QUESTIONS,
  addCheckState,
  isAveragingDown,
  newWorstCase,
  type AddAnswers,
  type AddCheckEntry,
  type AddKind,
} from "@/lib/trade-gates";
import { addAfterRCheck } from "@/lib/plan-validator";
import { fmtNumber } from "@/lib/utils";
import { YesNo } from "./yes-no";
import { usePrivacy } from "@/components/privacy";

const num = (raw: string) => {
  const n = Number(raw.trim().replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(n) ? n : null;
};

/**
 * WB-17: the questions before an add or a partial. All Yes to add, one No means hold what you
 * have. A partial asks only the first question. The check is logged on the plan.
 */
export function AddCheck({
  kind,
  direction,
  avgEntry,
  quantity,
  stop,
  target,
  perPoint,
  originalRisk,
  minRr,
  addAfterR = null,
  onClose,
  onLog,
}: {
  kind: AddKind;
  direction: "long" | "short";
  /** The open position now. */
  avgEntry: number;
  quantity: number;
  stop: number | null;
  /** First target of the plan, for the updated R:R. */
  target: number | null;
  perPoint: number | null;
  /** Dollar risk the plan started with. */
  originalRisk: number | null;
  minRr: number | null;
  /** WB-11: the profit in R after which the plan allows an add; null when it names none. */
  addAfterR?: number | null;
  onClose: () => void;
  onLog: (entry: AddCheckEntry) => Promise<void>;
}) {
  const hidden = usePrivacy();
  const [answers, setAnswers] = useState<AddAnswers>({});
  const [price, setPrice] = useState("");
  const [size, setSize] = useState("");
  const [stopText, setStopText] = useState(stop === null ? "" : String(stop));
  const [secured, setSecured] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addPrice = num(price);
  const addSize = num(size);
  const newStop = num(stopText);
  const averagingDown =
    kind === "add" && addPrice !== null && isAveragingDown(direction, avgEntry, addPrice);
  const state = addCheckState(kind, answers, averagingDown);
  const worst =
    kind === "add" && addPrice !== null && addSize !== null && addSize > 0 && newStop !== null
      ? newWorstCase({
          direction,
          avgEntry,
          quantity,
          addPrice,
          addQuantity: addSize,
          stop: newStop,
          perPoint: perPoint ?? 1,
          secured: num(secured) ?? 0,
          originalRisk,
        })
      : null;
  const distance = worst && newStop !== null ? Math.abs(worst.avgEntry - newStop) : 0;
  const rr =
    worst && target !== null && distance > 0 ? Math.abs(target - worst.avgEntry) / distance : null;
  const afterR =
    kind === "add" && addAfterR !== null
      ? addAfterRCheck({ direction, avgEntry, stop, addPrice, requiredR: addAfterR })
      : null;
  const unit = perPoint === null ? " pts" : "";
  const sign = perPoint === null ? "" : "$";

  const log = async (allowed: boolean) => {
    setBusy(true);
    setError("");
    try {
      await onLog({
        at: new Date().toISOString(),
        kind,
        answers,
        allowed,
        ...(worst && perPoint !== null
          ? { newRiskUsd: Math.round(worst.riskUsd * 100) / 100 }
          : {}),
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not log the check. Try again.");
      setBusy(false);
    }
  };

  const questions = kind === "partial" ? ADD_QUESTIONS.slice(0, 1) : ADD_QUESTIONS;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {kind === "add" ? "Before you add" : "Before you take a partial"}
          </DialogTitle>
          <DialogDescription>
            {kind === "add"
              ? "All four Yes to add. One No means hold what you have."
              : "One question before you take a partial."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {kind === "add" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1 text-meta text-muted-foreground">
                Add price
                <Input
                  inputMode="decimal"
                  className="font-mono"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-meta text-muted-foreground">
                Add size
                <Input
                  inputMode="decimal"
                  className="font-mono"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-meta text-muted-foreground">
                Stop after the add
                <Input
                  inputMode="decimal"
                  className="font-mono"
                  value={stopText}
                  onChange={(e) => setStopText(e.target.value)}
                />
              </label>
              <label className="grid gap-1 text-meta text-muted-foreground">
                Profit already secured ({perPoint === null ? "points" : "$"})
                <Input
                  inputMode="decimal"
                  className="font-mono"
                  value={secured}
                  onChange={(e) => setSecured(e.target.value)}
                />
              </label>
            </div>
          )}

          {averagingDown && (
            <p role="alert" className="text-body font-semibold text-danger-text">
              Rule break: this adds below your average entry. That is averaging down. Add to a
              position that works, never to one that does not.
            </p>
          )}

          <ul className="space-y-1">
            {questions.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3 px-2 py-1.5">
                <div className="min-w-0 text-body">
                  {q.text}
                  {q.id === "profit" && addAfterR !== null && kind === "add" && (
                    <p className="font-mono text-meta tabular-nums text-muted-foreground">
                      Your plan allows an add after +{addAfterR}R
                      {afterR?.currentR != null && `. At this price: ${afterR.currentR}R`}
                    </p>
                  )}
                  {q.id === "profit" && afterR?.ok === false && (
                    <p role="status" className="text-meta text-warn-text">
                      Below the profit your plan names before an add.
                    </p>
                  )}
                  {q.id === "worst-case" && worst && (
                    <p className="font-mono text-meta tabular-nums text-muted-foreground">
                      New worst case: {sign}
                      {perPoint !== null && hidden
                        ? "••••"
                        : fmtNumber(Math.max(worst.riskUsd, 0), 2)}
                      {unit}
                      {originalRisk !== null &&
                        perPoint !== null &&
                        ` (planned ${hidden ? "••••" : `$${fmtNumber(originalRisk, 2)}`})`}
                    </p>
                  )}
                  {q.id === "worst-case" && worst?.overOriginal && (
                    <p role="status" className="text-meta text-warn-text">
                      The worst case is bigger than the risk you planned.
                    </p>
                  )}
                  {q.id === "rr" && rr !== null && (
                    <p className="font-mono text-meta tabular-nums text-muted-foreground">
                      R:R now {fmtNumber(rr, 2)}R
                    </p>
                  )}
                  {q.id === "rr" && rr !== null && minRr !== null && rr < minRr && (
                    <p role="status" className="text-meta text-warn-text">
                      Below your minimum of {minRr}R.
                    </p>
                  )}
                </div>
                <YesNo
                  label={q.text}
                  value={answers[q.id]}
                  onChange={(yes) => setAnswers({ ...answers, [q.id]: yes })}
                />
              </li>
            ))}
          </ul>

          {state.hold && (
            <p
              role="status"
              className="rounded-lg border border-warn-border bg-warn-bg p-3 text-body text-warn-text"
            >
              Hold what you have.
            </p>
          )}
          {error && (
            <p role="alert" className="text-meta text-danger-text">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t pt-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {(state.hold || state.ruleBreak) && (
            <Button variant="outline" disabled={busy} onClick={() => void log(false)}>
              Log as hold
            </Button>
          )}
          <Button disabled={!state.allowed || busy} onClick={() => void log(true)}>
            {kind === "add" ? "Confirm add" : "Confirm partial"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
