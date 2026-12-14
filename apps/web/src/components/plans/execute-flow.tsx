"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { useConfirm } from "@/components/ui/use-confirm";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { targetLabel } from "@/lib/plan-lists";
import { mindGate } from "@/lib/plan-mind";
import { fmtPct } from "@/lib/rulebook";
import { RuleBanners } from "@/components/rule-banners";
import { cn } from "@/lib/utils";
import { postJson } from "@/lib/use-api";
import { DirectionBadge } from "./direction-badge";
import { MindQuestions } from "./mind-questions";
import { RuleChecks, useRiskCheck } from "./rule-checks";
import { ExecuteDialog } from "./plan-outcome";
import type { TradePlan } from "./types";

/**
 * Executing a trade, in two steps. First everything you check before entering: your standing
 * rules, the plan's confluences and the Stefan B mind questions. Only then the entry form,
 * prefilled from the plan. A skip reason opens the check without the answers.
 */
export function ExecuteFlow({
  plan,
  rules,
  riskUsd,
  open,
  onOpenChange,
  onChanged,
  onDone,
}: {
  plan: TradePlan;
  rules: string[];
  /** Dollar risk of the plan, for the rulebook risk cap (WB-01). */
  riskUsd: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
  onDone: (tradeKey: string | null) => void;
}) {
  const [step, setStep] = useState<"check" | "entry">("check");
  const [ticked, setTicked] = useState<string[]>(plan.checked);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [mind, setMind] = useState({ mind: plan.mind, mindSkip: plan.mindSkip });
  const [override, setOverride] = useState(plan.riskOverride);
  const [busy, setBusy] = useState(false);
  const { ask, dialog } = useConfirm();
  const [error, setError] = useState("");
  const risk = useRiskCheck({
    symbol: plan.symbol,
    direction: plan.direction,
    riskUsd,
    accountId: plan.accountId,
    planId: plan.id,
    override,
  });
  const locked = risk?.check.blocked ?? false;

  const openCount = risk?.status.positions.length ?? 0;
  const gate = mindGate(mind, { openPositions: openCount > 0 });
  const why = plan.thesis.trim().split("\n")[0]?.slice(0, 200) ?? "";
  const rulesDone = rules.every((r) => ticked.includes(r));
  const confluencesDone = plan.confluences.every((c) => confirmed.includes(c));
  const ready =
    !locked && (mind.mindSkip.trim() !== "" || (gate.ok && rulesDone && confluencesDone));

  const toggle = (set: Dispatch<SetStateAction<string[]>>, item: string) =>
    set((list) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]));

  const proceed = async () => {
    setBusy(true);
    setError("");
    try {
      await postJson(
        `/api/plans/${plan.id}`,
        {
          checked: ticked,
          mind: mind.mind,
          mindSkip: mind.mindSkip.trim(),
          riskOverride: override,
        },
        "PATCH",
      );
      onChanged();
      setStep("entry");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the check. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // a No means no trade: the plan is dropped with the denied question as the reason
  const skipTrade = async (reason: string) => {
    const ok = await ask({
      title: "Skip this trade?",
      description: `The plan is cancelled with the reason: ${reason}. You can reopen it from the plan.`,
      confirm: "Skip trade",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await postJson(
        `/api/plans/${plan.id}`,
        { status: "cancelled", outcomeReason: reason, mind: mind.mind, mindSkip: mind.mindSkip },
        "PATCH",
      );
      onChanged();
      onOpenChange(false);
      onDone(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not skip the trade. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (step === "entry")
    return (
      <ExecuteDialog
        plan={plan}
        step="Step 2 of 2"
        open={open}
        onOpenChange={onOpenChange}
        onDone={(tradeKey) => {
          onOpenChange(false);
          onDone(tradeKey);
        }}
      />
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-2xl">
        {dialog}
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Step 1 of 2: Before you enter {plan.symbol}
            <DirectionBadge direction={plan.direction} />
          </DialogTitle>
          <DialogDescription>
            Go through everything you check at the entry. The entry form opens when it is done.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-muted/60 p-3 font-mono text-body tabular-nums sm:grid-cols-4">
            <Cell label="Entry" value={plan.entry} />
            <Cell label="Stop" value={plan.stop} tone="text-loss-text" />
            <Cell label="Size" value={plan.size} />
            <Cell
              label="Targets"
              value={plan.targets.map((t, i) => `${targetLabel(i)} ${t.price}`).join("  ") || null}
              tone="text-profit-text"
            />
          </dl>

          <Checklist
            title="Your rules"
            items={rules}
            done={ticked}
            onToggle={(r) => toggle(setTicked, r)}
          />
          {plan.confluences.length > 0 && (
            <Checklist
              title="Confluences still there?"
              items={plan.confluences}
              done={confirmed}
              onToggle={(c) => toggle(setConfirmed, c)}
            />
          )}

          <section>
            <h3 className="mb-2 text-body font-semibold">Risk check</h3>
            <RuleChecks
              planId={plan.id}
              symbol={plan.symbol}
              direction={plan.direction}
              accountId={plan.accountId}
              riskUsd={riskUsd}
              override={override}
              onOverride={setOverride}
            />
          </section>

          <section>
            <h3 className="mb-2 text-body font-semibold">Mind check</h3>
            <div className="mb-3 space-y-2 empty:hidden">
              <RuleBanners show={["window", "bigWeek"]} />
              {risk?.status.eventDay && (
                <p
                  role="status"
                  className="rounded-lg border border-warn-border bg-warn-bg p-3 text-body text-warn-text"
                >
                  Event day: size {Math.round(risk.rb.eventDay.sizeFactor * 100)}%
                  {risk.rb.eventDay.noAnnouncementCandle && ", skip the announcement candle"}.
                </p>
              )}
              {(why || risk?.riskPct != null) && (
                <dl className="grid gap-1 rounded-lg bg-muted/60 p-3 text-body">
                  {why && (
                    <div>
                      <dt className="text-meta text-muted-foreground">Why this trade</dt>
                      <dd>{why}</dd>
                    </div>
                  )}
                  {risk?.riskPct != null && (
                    <div>
                      <dt className="text-meta text-muted-foreground">Risk</dt>
                      <dd className="font-mono tabular-nums">{fmtPct(risk.riskPct)} of equity</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
            <MindQuestions
              mind={mind.mind}
              mindSkip={mind.mindSkip}
              open={
                openCount > 0 ? { count: openCount, sameBet: risk?.sameBet ?? null } : undefined
              }
              onChange={setMind}
              onSkipTrade={(reason) => void skipTrade(reason)}
            />
          </section>

          {error && (
            <p role="alert" className="text-meta text-loss-text">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <span className="text-meta text-muted-foreground">
            {ready
              ? "All checked."
              : locked
                ? "The risk is above your cap: lower the size or write an override reason."
                : "Tick every rule, confirm each confluence, answer every question — or skip with a reason."}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={!ready || busy} onClick={() => void proceed()}>
              Continue to entry
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Cell({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number | null;
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="font-sans text-meta text-muted-foreground">{label}</dt>
      <dd className={cn("truncate font-semibold", value !== null && tone)}>{value ?? "–"}</dd>
    </div>
  );
}

function Checklist({
  title,
  items,
  done,
  onToggle,
}: {
  title: string;
  items: string[];
  done: string[];
  onToggle: (item: string) => void;
}) {
  return (
    <section>
      <h3 className="mb-2 text-body font-semibold">{title}</h3>
      <ul className="grid gap-1">
        {items.map((item) => {
          const on = done.includes(item);
          return (
            <li key={item}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(item)}
                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-body hover:bg-accent"
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                    on
                      ? "border-2 border-[var(--focus)] bg-[var(--selected-bg)] text-foreground"
                      : "border-muted-foreground",
                  )}
                >
                  {on && <Check className="size-3" />}
                </span>
                <span className={cn(on && "text-muted-foreground")}>{item}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
