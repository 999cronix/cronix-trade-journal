"use client";

import { useState } from "react";
import { Check, CircleSlash, SkipForward, Undo2, X } from "lucide-react";
import { ManualTradeEntry } from "@/components/manual-trade-entry";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PLAN_STATUS_LABEL, type PlanStatus } from "@/lib/trade-plan";
import { cn, toLocalInputValue } from "@/lib/utils";
import { postJson } from "@/lib/use-api";
import { DirectionBadge } from "./direction-badge";
import { STATUS_BAR } from "./status";
import type { PlanListItem } from "./types";

const ACTIONS = [
  { status: "executed", icon: Check },
  { status: "not_triggered", icon: CircleSlash },
  { status: "missed", icon: SkipForward },
  { status: "cancelled", icon: X },
] as const satisfies readonly { status: PlanStatus; icon: unknown }[];

type Asked = "executed" | "not_triggered" | "missed" | "cancelled" | null;

/**
 * Closes out a plan from its card. Each outcome asks for what belongs to it: an executed plan
 * takes the fills (and becomes a real trade), a missed one becomes a missed trade, and a plan
 * that never triggered or was dropped takes a short reason.
 */
export function PlanOutcome({ plan, onChanged }: { plan: PlanListItem; onChanged: () => void }) {
  const [asked, setAsked] = useState<Asked>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const done = () => {
    setAsked(null);
    setError("");
    onChanged();
  };
  async function reset() {
    setBusy(true);
    try {
      await postJson(`/api/plans/${plan.id}`, { status: "planned" }, "PATCH");
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not move the plan back to planned. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t px-3 py-2">
      {plan.status === "planned" ? (
        <div className="grid grid-cols-2 gap-1.5">
          {ACTIONS.map(({ status, icon: Icon }) => (
            <button
              key={status}
              type="button"
              onClick={() => setAsked(status)}
              className={cn(
                "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border text-meta transition-colors hover:bg-accent",
                status === "executed" && "border-profit/40 text-profit-text hover:bg-profit/10",
              )}
            >
              <Icon className="size-3.5" />
              {PLAN_STATUS_LABEL[status]}
            </button>
          ))}
        </div>
      ) : (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg px-3 py-2 text-body font-semibold",
            STATUS_BAR[plan.status],
          )}
        >
          {(() => {
            const Icon = ACTIONS.find((x) => x.status === plan.status)?.icon;
            return Icon ? <Icon className="size-4" /> : null;
          })()}
          {PLAN_STATUS_LABEL[plan.status]}
          <button
            type="button"
            disabled={busy}
            onClick={() => void reset()}
            className="ml-auto inline-flex min-h-7 items-center gap-1 rounded px-2 text-meta font-normal hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Undo2 className="size-3" /> Back to planned
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-meta text-loss-text">
          {error}
        </p>
      )}

      <ExecuteDialog
        plan={plan}
        open={asked === "executed"}
        onOpenChange={(open) => !open && setAsked(null)}
        onDone={done}
      />

      <Dialog open={asked === "missed"} onOpenChange={(open) => !open && setAsked(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Missed: {plan.symbol}</DialogTitle>
            <DialogDescription>
              Saved under Missed trades so you can learn from it; the plan is marked missed.
            </DialogDescription>
          </DialogHeader>
          <MissedForm plan={plan} onDone={done} />
        </DialogContent>
      </Dialog>

      <Dialog
        open={asked === "not_triggered" || asked === "cancelled"}
        onOpenChange={(open) => !open && setAsked(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {asked === "cancelled" ? "Drop plan" : "Not triggered"}: {plan.symbol}
            </DialogTitle>
            <DialogDescription>
              {asked === "cancelled" ? "Why did you drop the plan?" : "What did price do instead?"}
            </DialogDescription>
          </DialogHeader>
          {asked && asked !== "executed" && asked !== "missed" && (
            <ReasonForm plan={plan} status={asked} onDone={done} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type ExecutablePlan = Pick<
  PlanListItem,
  "id" | "symbol" | "accountId" | "direction" | "size" | "entry"
>;

/**
 * The Add trade form (with Add execution) opened from a plan: it starts with the plan's
 * account, symbol, side, size and entry, and saving it records a real trade linked to the plan.
 */
export function ExecuteDialog({
  plan,
  open,
  onOpenChange,
  onDone,
  step,
}: {
  /** "Step 2 of 2" when this form follows the entry check. */
  step?: string;
  plan: ExecutablePlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (tradeKey: string | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {step ? `${step}: ` : ""}Executed: {plan.symbol}
            {step && <DirectionBadge direction={plan.direction} />}
          </DialogTitle>
          <DialogDescription>
            Enter what you actually filled. It is saved as a trade, linked to this plan, and the
            plan moves out of Planned. Add the exit if the trade is already closed.
          </DialogDescription>
        </DialogHeader>
        <ManualTradeEntry
          endpoint={`/api/plans/${plan.id}/execute`}
          start={{
            accountId: plan.accountId ?? undefined,
            symbol: plan.symbol,
            side: plan.direction === "long" ? "buy" : "sell",
            quantity: plan.size?.toString() ?? "",
            price: plan.entry?.toString() ?? "",
            datetime: toLocalInputValue(new Date().toISOString()),
          }}
          onSaved={(result) => onDone(result.tradeKey ?? null)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Saves a missed trade from the plan's own levels, then marks the plan missed. */
function MissedForm({ plan, onDone }: { plan: PlanListItem; onDone: () => void }) {
  const [entry, setEntry] = useState(plan.entry?.toString() ?? "");
  const [stop, setStop] = useState(plan.stop?.toString() ?? "");
  const [target, setTarget] = useState(plan.target?.toString() ?? "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const price = (value: string) => (value.trim() === "" ? null : Number(value.replace(",", ".")));

  async function save() {
    setBusy(true);
    try {
      await postJson("/api/workspace/missed", {
        symbol: plan.symbol,
        direction: plan.direction,
        observedAt: plan.plannedAt,
        playbookId: plan.playbookId,
        entry: price(entry),
        stop: price(stop),
        target: price(target),
        notes,
      });
      await postJson(
        `/api/plans/${plan.id}`,
        { status: "missed", outcomeReason: notes.trim() },
        "PATCH",
      );
      onDone();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the missed trade. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["Entry", entry, setEntry],
            ["Stop", stop, setStop],
            ["Target", target, setTarget],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="grid gap-1 text-meta text-muted-foreground">
            {label}
            <Input
              inputMode="decimal"
              value={value}
              onChange={(e) => set(e.target.value)}
              className="font-mono"
            />
          </label>
        ))}
      </div>
      <Textarea
        rows={4}
        aria-label="Why you missed it"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Why did you miss it? What will you do differently?"
      />
      {error && (
        <p role="alert" className="text-meta text-loss-text">
          {error}
        </p>
      )}
      <Button onClick={() => void save()} disabled={busy || !notes.trim()}>
        Save as missed
      </Button>
    </div>
  );
}

/** A short reason for a plan that never triggered or was dropped, kept in the plan's review. */
function ReasonForm({
  plan,
  status,
  onDone,
}: {
  plan: PlanListItem;
  status: "not_triggered" | "cancelled";
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    try {
      const review = [plan.review.trim(), reason.trim()].filter(Boolean).join("\n\n");
      await postJson(
        `/api/plans/${plan.id}`,
        { status, outcomeReason: reason.trim(), ...(reason.trim() ? { review } : {}) },
        "PATCH",
      );
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the reason. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Textarea
        rows={4}
        aria-label={`Reason for ${PLAN_STATUS_LABEL[status].toLowerCase()}`}
        placeholder="Why? What will you do differently?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-meta text-loss-text">
          {error}
        </p>
      )}
      <Button onClick={() => void save()} disabled={busy || !reason.trim()}>
        Save as {PLAN_STATUS_LABEL[status].toLowerCase()}
      </Button>
    </div>
  );
}
