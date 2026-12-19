"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { LockOpen, Pencil, Trash2 } from "lucide-react";
import { Attachments } from "@/components/attachments";
import { Markdown } from "@/components/rich-editor";
import { Button } from "@/components/ui/button";
import { targetLabel } from "@/lib/plan-lists";
import { mindQuestions } from "@/lib/plan-mind";
import { finishProblems } from "@/lib/plan-validator";
import { useRulebook } from "@/lib/use-rulebook";
import { RuleBanners } from "@/components/rule-banners";
import { useDayGate } from "@/components/day-gate";
import { PLAN_STATUS_LABEL, planMetrics, pointValue } from "@/lib/trade-plan";
import { cn, fmtNumber } from "@/lib/utils";
import { postJson } from "@/lib/use-api";
import { toChips } from "./chips-input";
import { DirectionBadge } from "./direction-badge";
import { ExecuteFlow } from "./execute-flow";
import { InTrade } from "./in-trade";
import { RuleChecks } from "./rule-checks";
import { useConfirm } from "@/components/ui/use-confirm";
import { OutcomeDialog, type OutcomeStatus } from "./outcome-dialog";
import { ACTION_LABEL } from "./steps-editor";
import { STATUS_STYLE } from "./status";
import { StatusIcon } from "./status-icon";
import { StefanSheet } from "./stefan-plan-fields";
import type { LinkableTrade, TradePlan } from "./types";
import { useMoney } from "@/lib/use-money";

/**
 * A finished plan as a one-page sheet to read while trading. Draft plans only offer editing;
 * a finished one offers what can happen next: execute the trade, it never triggered, you missed
 * it, or you drop it. Each opens its own screen.
 */
export function PlanCockpit({
  plan,
  trade,
  rules,
  multipliers,
  onChanged,
  onEdit,
  onBack,
}: {
  plan: TradePlan;
  trade: LinkableTrade | null;
  rules: string[];
  multipliers: Record<string, number>;
  onChanged: () => void;
  onEdit: () => void;
  onBack: () => void;
}) {
  const money = useMoney();
  const [executing, setExecuting] = useState(false);
  const [outcome, setOutcome] = useState<OutcomeStatus | null>(null);
  const [error, setError] = useState("");
  const { ask, dialog } = useConfirm();
  const gate = useDayGate();

  const perPoint = pointValue(plan.symbol, multipliers);
  const base = {
    direction: plan.direction,
    entry: plan.entry,
    stop: plan.stop,
    size: plan.size,
    riskAmount: plan.riskAmount,
  };
  const summary = planMetrics({ ...base, target: plan.targets[0]?.price ?? null }, perPoint);
  const { data: rulebook } = useRulebook(plan.accountId);
  const answers = mindQuestions(
    rulebook?.rulebook.maxRiskPct,
    plan.mind["open-risk"] ? { count: 1, sameBet: null } : undefined,
  ).filter((q) => (plan.mind[q.id] ?? "").trim());
  const yesNo = plan.mind.v === "2";
  // WB-17 to WB-19: what the open position of an executed plan needs
  const live = plan.status === "executed" && trade?.status === "open";

  const confirmOutcome = async (reason: string) => {
    if (!outcome) return;
    await postJson(`/api/plans/${plan.id}`, { status: outcome, outcomeReason: reason }, "PATCH");
    setOutcome(null);
    onChanged();
    onBack();
  };
  // WB-44: a plan finished when calm does not open again with one click
  const unlock = async () => {
    const ok = await ask({
      title: "Unlock calm plan?",
      description:
        "You locked this plan when calm" +
        (plan.readyAt ? " (" + plan.readyAt.slice(0, 16).replace("T", " ") + ")" : "") +
        ". Under live candles, urgency does not get a vote (036 p. 11). Unlock only if higher-timeframe structure genuinely changed before entry — never to widen a stop or chase price.",
      confirm: "Structure changed — unlock",
    });
    if (!ok) return;
    try {
      await postJson(`/api/plans/${plan.id}`, { ready: false }, "PATCH");
      onChanged();
      onEdit();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not unlock. Try again.");
    }
  };
  const remove = async () => {
    const ok = await ask({
      title: "Delete plan?",
      description: `“${plan.title || "Untitled plan"}” and its screenshots are removed. This cannot be undone.`,
      confirm: "Delete plan",
    });
    if (!ok) return;
    try {
      await postJson(`/api/plans/${plan.id}`, undefined, "DELETE");
      onChanged();
      onBack();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete. Try again.");
    }
  };

  const open = plan.status === "planned";
  const ready = open && plan.readyAt !== null;
  // WB-07: Execute needs the six required fields, also on plans finished before they existed
  const blockers = finishProblems({
    symbol: plan.symbol,
    direction: plan.direction,
    entry: plan.entry,
    stop: plan.stop,
    invalidation: plan.invalidation,
    thesis: plan.thesis,
    scenarios: plan.scenarios,
  });
  const indicators = toChips(plan.indicators);
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      {dialog}
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-title font-semibold">{plan.title || "Untitled plan"}</h2>
        <DirectionBadge direction={plan.direction} />
        <span className="font-mono text-body font-semibold">{plan.symbol}</span>
        <span className="rounded-md border px-2 py-0.5 text-meta text-muted-foreground">
          {plan.horizon === "weekly" ? "Weekly" : "Daily"}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-meta",
            STATUS_STYLE[plan.status],
          )}
        >
          <StatusIcon status={plan.status} />
          {open && !ready ? "Draft" : PLAN_STATUS_LABEL[plan.status]}
        </span>
        <div className="ml-auto flex gap-2">
          {ready ? (
            <Button variant="outline" size="sm" onClick={() => void unlock()}>
              <LockOpen /> Unlock to edit
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={onEdit}>
              <Pencil /> Edit
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-loss-text"
            onClick={() => void remove()}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      </header>

      {!plan.readyAt && open && (
        <p className="rounded-lg border border-dashed p-3 text-body text-muted-foreground">
          This plan is a draft. Finish it in the editor and it becomes the sheet you execute from.
        </p>
      )}
      {!open && plan.outcomeReason && (
        <p className="rounded-lg bg-muted/60 p-3 text-body">
          <span className="">{PLAN_STATUS_LABEL[plan.status]}: </span>
          {plan.outcomeReason}
        </p>
      )}

      {open && (
        <div className="space-y-2 empty:hidden">
          <RuleBanners show={["window", "bigWeek"]} />
          <RuleChecks
            className="rounded-lg border bg-card p-3"
            planId={plan.id}
            symbol={plan.symbol}
            direction={plan.direction}
            accountId={plan.accountId}
            riskUsd={summary.riskUsd}
            override={plan.riskOverride}
            onOverride={async (riskOverride) => {
              try {
                await postJson(`/api/plans/${plan.id}`, { riskOverride }, "PATCH");
                onChanged();
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Could not save the reason.");
              }
            }}
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-body tabular-nums sm:grid-cols-3">
            <Field label="Entry" value={plan.entry === null ? null : String(plan.entry)} />
            <Field
              label="Stop (SL)"
              tone="text-loss-text"
              value={plan.stop === null ? null : String(plan.stop)}
            />
            <Field label="Size" value={plan.size === null ? null : String(plan.size)} />
            <Field
              label="$ risk"
              tone="text-loss-text"
              value={summary.riskUsd === null ? null : money(-summary.riskUsd)}
            />
            <Field
              label="R:R"
              value={summary.rr === null ? null : `${fmtNumber(summary.rr, 2)}R`}
            />
            {plan.marketPhase && <Field label="Market" value={plan.marketPhase} />}
          </dl>
          {summary.error && (
            <p role="alert" className="text-body text-loss-text">
              {summary.error}
            </p>
          )}

          <div>
            <div className="mb-1.5 text-meta text-muted-foreground">Targets</div>
            {plan.targets.length === 0 && (
              <p className="text-body text-muted-foreground">No targets.</p>
            )}
            <ol className="space-y-1.5">
              {plan.targets.map((t, i) => {
                const m = planMetrics({ ...base, target: t.price }, perPoint);
                return (
                  <li
                    key={i}
                    className="grid grid-cols-[3.5rem_1fr_auto_auto_auto] items-center gap-3 font-mono text-body tabular-nums"
                  >
                    <span className="font-sans text-meta text-profit-text">{targetLabel(i)}</span>
                    <span>{String(t.price)}</span>
                    <span>{m.rr === null ? "–" : `${fmtNumber(m.rr, 2)}R`}</span>
                    <span>{m.rewardUsd === null ? "–" : money(m.rewardUsd)}</span>
                    <span className="text-meta text-muted-foreground">
                      {t.closePct !== undefined ? `${t.closePct}%` : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section className="space-y-4 rounded-lg border bg-card p-4">
          <Block title="Management">
            {live && trade && rulebook && (
              <InTrade
                plan={plan}
                trade={trade}
                rb={rulebook.rulebook}
                status={rulebook.status}
                perPoint={perPoint}
                riskUsd={summary.riskUsd}
                onChanged={onChanged}
              />
            )}
            {plan.steps.length === 0 ? (
              <p className="text-body text-muted-foreground">No steps.</p>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-body">
                {plan.steps.map((s, i) => (
                  <li key={i}>
                    <span className="">{s.when}</span>
                    {" → "}
                    {ACTION_LABEL[s.action]}
                    {s.price !== undefined && ` @ ${s.price}`}
                    {s.pct !== undefined && ` ${s.pct}%`}
                    {s.r !== undefined && ` +${s.r}R`}
                    {s.note && <span className="text-muted-foreground"> · {s.note}</span>}
                  </li>
                ))}
              </ol>
            )}
          </Block>
          {indicators.length > 0 && (
            <Block title="Indicators and tools">
              <Chips items={indicators} />
            </Block>
          )}
          {plan.confluences.length > 0 && (
            <Block title="Confluences">
              <Chips items={plan.confluences} />
            </Block>
          )}
          {plan.invalidation && (
            <Block title="Invalid if">
              <p className="text-body">{plan.invalidation}</p>
            </Block>
          )}
        </section>
      </div>

      {(plan.thesis || plan.scenarios.length > 0) && (
        <section className="grid gap-4 rounded-lg border bg-card p-4 lg:grid-cols-2">
          {plan.thesis && (
            <Block title="Why this trade">
              <div className="text-body">
                <Markdown>{plan.thesis}</Markdown>
              </div>
            </Block>
          )}
          {plan.scenarios.length > 0 && (
            <Block title="If … then …">
              <ul className="space-y-1.5 text-body">
                {plan.scenarios.map((s, i) => (
                  <li key={i}>
                    <span className="text-muted-foreground">If </span>
                    {s.if}
                    <span className="text-muted-foreground"> then </span>
                    {s.then}
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </section>
      )}

      <StefanSheet plan={plan} />

      <section className="rounded-lg border bg-card p-4">
        <Block title="Screenshots">
          <Attachments type="plan" id={plan.id} />
        </Block>
      </section>

      {answers.length > 0 && (
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-body font-semibold">
            Mind check answers ({answers.length})
          </summary>
          <dl className="mt-2 space-y-2 text-body">
            {answers.map((q) => (
              <div key={q.id}>
                <dt className="text-meta text-muted-foreground">{q.text}</dt>
                <dd className={cn(yesNo && "capitalize")}>{plan.mind[q.id]}</dd>
              </div>
            ))}
          </dl>
          {plan.mindSkip && <p className="mt-2 text-meta">Skipped: {plan.mindSkip}</p>}
        </details>
      )}

      {plan.addChecks.length > 0 && (
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-body font-semibold">
            Add and partial checks ({plan.addChecks.length})
          </summary>
          <ul className="mt-2 space-y-1 text-body">
            {plan.addChecks.map((c) => (
              <li key={c.at}>
                <span className="font-mono text-meta tabular-nums text-muted-foreground">
                  {new Date(c.at).toLocaleString()}
                </span>{" "}
                {c.kind === "add" ? "Add" : "Partial"}: {c.allowed ? "allowed" : "held"}
                {c.newRiskUsd != null && ` · worst case ${money(c.newRiskUsd).replace("+", "")}`}
              </li>
            ))}
          </ul>
        </details>
      )}

      {ready && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-background py-3">
          {gate.node}
          <Button
            size="lg"
            disabled={gate.locked || blockers.length > 0}
            onClick={() => setExecuting(true)}
          >
            Execute trade
          </Button>
          {blockers.length > 0 && (
            <p role="status" className="min-w-0 flex-1 text-meta text-warn-text">
              Execute needs: {blockers.join("; ")}. Unlock the plan to fill it in.
            </p>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setOutcome("not_triggered")}>
              Not triggered
            </Button>
            <Button variant="outline" onClick={() => setOutcome("missed")}>
              Missed
            </Button>
            <Button variant="ghost" onClick={() => setOutcome("cancelled")}>
              Drop plan
            </Button>
          </div>
        </div>
      )}
      {!open && trade && (
        <Link
          href={`/trades/${encodeURIComponent(trade.key)}`}
          className="text-body text-link hover:underline"
        >
          Open trade
        </Link>
      )}

      {error && (
        <p role="alert" className="text-body text-loss-text">
          {error}
        </p>
      )}
      {outcome && (
        <OutcomeDialog
          status={outcome}
          onClose={() => setOutcome(null)}
          onConfirm={confirmOutcome}
        />
      )}
      {executing && (
        <ExecuteFlow
          plan={plan}
          rules={rules}
          riskUsd={summary.riskUsd}
          open
          onOpenChange={setExecuting}
          onChanged={onChanged}
          onDone={() => {
            onChanged();
            onBack();
          }}
        />
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 text-meta text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((c) => (
        <span key={c} className="rounded-md border bg-muted/50 px-2 py-0.5 text-meta">
          {c}
        </span>
      ))}
    </div>
  );
}

function Field({ label, value, tone }: { label: string; value: string | null; tone?: string }) {
  return (
    <div>
      <dt className="font-sans text-meta text-muted-foreground">{label}</dt>
      <dd className={cn("text-title font-semibold", value !== null && tone)}>{value ?? "–"}</dd>
    </div>
  );
}
