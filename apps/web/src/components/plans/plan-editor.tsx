"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Check, Mic, Plus, Save, Trash2 } from "lucide-react";
import { Attachments } from "@/components/attachments";
import { Button } from "@/components/ui/button";
import { OptionSelect } from "@/components/ui/option-select";
import { Textarea } from "@/components/ui/textarea";
import {
  PLAN_STATUS_LABEL,
  PLAN_STATUSES,
  planMetrics,
  planVsActual,
  pointValue,
  TIMEFRAMES,
} from "@/lib/trade-plan";
import { cn, fmtNumber, parseDecimal, pnlClass } from "@/lib/utils";
import { postJson } from "@/lib/use-api";
import { ExecuteFlow } from "./execute-flow";
import { OutcomeDialog, type OutcomeStatus } from "./outcome-dialog";
import { STATUS_STYLE } from "./status";
import { StatusIcon } from "./status-icon";
import { CircuitBreaker } from "@/components/circuit-breaker";
import { ChipsInput, fromChips, toChips } from "./chips-input";
import { useConfirm } from "@/components/ui/use-confirm";
import { PlanRules } from "./plan-rules";
import { MarketRuleHints } from "./market-rule-hints";
import { WeekChip } from "./week-type";
import { PlanAssistPanel } from "./plan-assist-panel";
import { RuleChecks } from "./rule-checks";
import { TargetsEditor } from "./targets-editor";
import { StepsEditor } from "./steps-editor";
import {
  confluenceLabel,
  finishProblems,
  missingRequired,
  reclaimGaps,
} from "@/lib/plan-validator";
import {
  AfterField,
  ConfluenceBlock,
  ContextField,
  CvdField,
  ExitHint,
  FinishNotice,
  FocusHint,
  LevelsBlock,
  MyHand,
  OrderFields,
  RangeBlock,
  ScenarioGate,
  ScenarioTemplateButton,
  TargetTools,
  TriggerField,
  WhyField,
} from "./stefan-plan-fields";
import { useMarketRules } from "./market-rule-hints";
import { assetFor } from "@/lib/outlook-assets";
import type { LinkableTrade, Playbook, TradePlan } from "./types";
import { useMoney } from "@/lib/use-money";
import { MonetaryField } from "@/components/privacy";

const SETUP_TYPES = [
  { value: "stefan-1", label: "Stefan 1" },
  { value: "stefan-2", label: "Stefan 2" },
  { value: "custom", label: "Custom" },
];

const NUMBERS = ["entry", "stop", "size", "riskAmount", "rangeHigh", "rangeLow"] as const;
type NumberKey = (typeof NUMBERS)[number];
type Draft = Omit<TradePlan, NumberKey> & Record<NumberKey, string>;

const toDraft = (plan: TradePlan): Draft => ({
  ...plan,
  ...(Object.fromEntries(NUMBERS.map((k) => [k, plan[k]?.toString() ?? ""])) as Record<
    NumberKey,
    string
  >),
});
const num = (value: string) => {
  if (!value.trim()) return null;
  const n = parseDecimal(value);
  return Number.isFinite(n) ? n : null;
};

/** One plan: the thesis and levels on the left, rules + execution summary in view on the right. */
export function PlanEditor({
  plan,
  trade,
  rules,
  multipliers,
  playbooks,
  accounts,
  onSaved,
  onFinished,
  onDeleted,
}: {
  plan: TradePlan;
  trade: LinkableTrade | null;
  rules: string[];
  multipliers: Record<string, number>;
  playbooks: Playbook[];
  accounts: { id: string; name: string }[];
  onSaved: () => void;
  /** The plan was saved and marked finished: show its sheet. */
  onFinished: () => void;
  onDeleted: () => void;
}) {
  const money = useMoney();
  const [draft, setDraft] = useState(() => toDraft(plan));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const [executing, setExecuting] = useState(false);
  const { ask, dialog } = useConfirm();
  const [saved, setSaved] = useState(false);
  const [outcome, setOutcome] = useState<OutcomeStatus | null>(null);
  const [assisting, setAssisting] = useState(false);

  const set = (change: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setDirty(true);
    setSaved(false);
  };
  // the first take-profit drives the summary metrics; each row shows its own in TargetsEditor
  const levels = {
    direction: draft.direction,
    entry: num(draft.entry),
    stop: num(draft.stop),
    target: draft.targets[0]?.price ?? null,
    size: num(draft.size),
    riskAmount: num(draft.riskAmount),
  };
  const perPoint = pointValue(draft.symbol, multipliers);
  const m = planMetrics(levels, perPoint);
  const autoRisk = planMetrics({ ...levels, riskAmount: null }, perPoint).riskUsd;
  const strategy = playbooks.find((p) => p.id === draft.playbookId) ?? null;
  const actual = trade ? planVsActual(levels, m.riskUsd, trade) : null;
  const facts = {
    symbol: draft.symbol,
    direction: draft.direction,
    entry: levels.entry,
    stop: levels.stop,
    invalidation: draft.invalidation,
    thesis: draft.thesis,
  };
  const problems = finishProblems({ ...facts, scenarios: draft.scenarios });
  // after a failed "Finish plan" the empty required fields are marked until they are filled
  const missing = tried ? missingRequired(facts) : [];
  const gaps = reclaimGaps(draft.scenarios);
  const { data: marketData } = useMarketRules();
  const backInside = marketData?.wyckoff[assetFor(draft.symbol)]?.backInside ?? false;

  async function save(change: Partial<Draft> = {}) {
    const next = { ...draft, ...change };
    setBusy(true);
    try {
      await postJson(
        `/api/plans/${plan.id}`,
        {
          ...next,
          ...Object.fromEntries(NUMBERS.map((k) => [k, num(next[k])])),
        },
        "PATCH",
      );
      setDraft(next);
      setDirty(false);
      setSaved(true);
      setError("");
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the plan. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // finishing locks the plan into its read-only sheet, where the execution buttons live
  async function finish() {
    if (problems.length > 0) {
      setTried(true);
      return;
    }
    setBusy(true);
    try {
      await postJson(
        `/api/plans/${plan.id}`,
        {
          ...draft,
          ...Object.fromEntries(NUMBERS.map((k) => [k, num(draft[k])])),
          ready: true,
        },
        "PATCH",
      );
      setDirty(false);
      setError("");
      onSaved();
      onFinished();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not finish the plan. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Cmd/Ctrl+S saves; leaving with unsaved changes asks first
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void save();
      }
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", leave);
    };
  });

  // rule ticks and the outcome are saved immediately: they happen while executing
  const toggleRule = (rule: string) => {
    const checked = draft.checked.includes(rule)
      ? draft.checked.filter((r) => r !== rule)
      : [...draft.checked, rule];
    void save({ checked });
  };

  async function remove() {
    const ok = await ask({
      title: "Delete plan?",
      description: `The ${draft.symbol} plan and its screenshots are removed. This cannot be undone.`,
      confirm: "Delete plan",
    });
    if (!ok) return;
    try {
      await postJson(`/api/plans/${plan.id}`, undefined, "DELETE");
      onDeleted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the plan. Try again.");
    }
  }

  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      {dialog}
      <div className="min-w-0 space-y-4">
        {/* market */}
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <input
              aria-label="Symbol"
              value={draft.symbol}
              onChange={(e) => set({ symbol: e.target.value.toUpperCase() })}
              className="h-10 w-32 rounded-lg border bg-background px-3 text-title font-semibold"
            />
            <div role="group" aria-label="Direction" className="flex rounded-lg border p-0.5">
              {(["long", "short"] as const).map((d) => {
                const Arrow = d === "long" ? ArrowUpRight : ArrowDownRight;
                const on = draft.direction === d;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ direction: d })}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-4 py-1.5 text-body font-semibold transition-colors",
                      on
                        ? d === "long"
                          ? "bg-profit/15 text-profit-text ring-1 ring-profit/60"
                          : "bg-loss/15 text-loss-text ring-1 ring-loss/60"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Arrow className="size-4" aria-hidden />
                    {d}
                  </button>
                );
              })}
            </div>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-meta",
                STATUS_STYLE[draft.status],
              )}
            >
              <StatusIcon status={draft.status} />
              {PLAN_STATUS_LABEL[draft.status]}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <span aria-live="polite" className="text-meta text-muted-foreground">
                {dirty ? "Unsaved" : saved ? "Saved" : ""}
              </span>
              {plan.status === "planned" && (
                <Button variant="outline" onClick={() => setAssisting(true)}>
                  <Mic /> Dictate or paste plan
                </Button>
              )}
              <Button variant="outline" onClick={() => void save()} disabled={busy || !dirty}>
                <Save /> Save
              </Button>
              <Button onClick={() => void finish()} disabled={busy}>
                <Check /> {plan.readyAt ? "Save & close" : "Finish plan"}
              </Button>
            </div>
          </div>
          {tried && <FinishNotice problems={problems} />}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Labeled label="Account">
              <OptionSelect
                className="h-9 w-full"
                value={draft.accountId ?? ""}
                onValueChange={(v) => set({ accountId: v || null })}
              >
                <option value="">No account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </OptionSelect>
            </Labeled>
            <Labeled label="Strategy">
              <OptionSelect
                className="h-9 w-full"
                value={draft.playbookId ?? ""}
                onValueChange={(v) => set({ playbookId: v || null })}
              >
                <option value="">No strategy</option>
                {playbooks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </OptionSelect>
            </Labeled>
          </div>
          <FocusHint playbooks={playbooks} playbookId={draft.playbookId} />
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-meta text-muted-foreground">Timeframe</span>
            {TIMEFRAMES.map((tf) => (
              <Chip
                key={tf}
                active={draft.timeframe === tf}
                onClick={() => set({ timeframe: draft.timeframe === tf ? "" : tf })}
              >
                {tf}
              </Chip>
            ))}
          </div>
        </Card>

        <Card title="Setup">
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label="Title">
              <input
                value={draft.title}
                maxLength={120}
                placeholder="e.g. Short ATH sweep"
                onChange={(e) => set({ title: e.target.value })}
                className="h-9 w-full rounded-md border bg-background px-2 text-body"
              />
            </Labeled>
            <div className="grid gap-1 text-meta text-muted-foreground">
              Indicators and tools
              <ChipsInput
                label="Add indicator or tool"
                placeholder="e.g. 15min, then Enter"
                value={toChips(draft.indicators)}
                onChange={(chips) => set({ indicators: fromChips(chips) })}
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-meta text-muted-foreground">Horizon</span>
            {(["daily", "weekly"] as const).map((h) => (
              <Chip key={h} active={draft.horizon === h} onClick={() => set({ horizon: h })}>
                {h === "daily" ? "Daily" : "Weekly"}
              </Chip>
            ))}
            <span className="ml-3 mr-1 text-meta text-muted-foreground">Setup</span>
            {SETUP_TYPES.map((s) => (
              <Chip
                key={s.value}
                active={draft.setupType === s.value}
                onClick={() => set({ setupType: draft.setupType === s.value ? "" : s.value })}
              >
                {s.label}
              </Chip>
            ))}
          </div>
        </Card>
        <WeekChip />
        <MarketRuleHints
          symbol={draft.symbol}
          direction={draft.direction}
          horizon={draft.horizon}
        />

        {/* thesis */}
        <Card title="Why this trade, in one sentence">
          <WhyField
            value={draft.thesis}
            invalid={missing.includes("thesis")}
            onChange={(thesis) => set({ thesis })}
          />
          <div className="mt-3">
            <ContextField value={draft.context} onChange={(context) => set({ context })} />
          </div>
        </Card>

        {/* scenarios */}
        <Card
          title="If … then …"
          action={
            <div className="flex items-center gap-1">
              <ScenarioTemplateButton
                scenarios={draft.scenarios}
                onChange={(scenarios) => set({ scenarios })}
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => set({ scenarios: [...draft.scenarios, { if: "", then: "" }] })}
              >
                <Plus /> Scenario
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            {draft.scenarios.map((s, i) => {
              const update = (change: Partial<typeof s>) =>
                set({
                  scenarios: draft.scenarios.map((x, j) => (j === i ? { ...x, ...change } : x)),
                });
              return (
                <div key={i} className="space-y-1">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 w-5 shrink-0 text-meta text-muted-foreground">If</span>
                    <Textarea
                      aria-label={`Scenario ${i + 1} condition`}
                      rows={1}
                      placeholder="price sweeps the low and closes back inside"
                      value={s.if}
                      onChange={(e) => update({ if: e.target.value })}
                      className="min-h-9 flex-1 resize-none field-sizing-content"
                    />
                    <span className="mt-2 w-9 shrink-0 text-meta text-muted-foreground">then</span>
                    <Textarea
                      aria-label={`Scenario ${i + 1} action`}
                      rows={1}
                      placeholder="enter on the 1m FVG, stop below the sweep"
                      value={s.then}
                      onChange={(e) => update({ then: e.target.value })}
                      className="min-h-9 flex-1 resize-none field-sizing-content"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 shrink-0"
                      aria-label="Remove scenario"
                      onClick={() => set({ scenarios: draft.scenarios.filter((_, j) => j !== i) })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <ScenarioGate scenario={s} gap={gaps.includes(i)} onChange={update} />
                </div>
              );
            })}
            {draft.scenarios.length === 0 && (
              <p className="text-body text-muted-foreground">
                Decide now what you do when price does X, so there is nothing to improvise later.
              </p>
            )}
          </div>
          <div className="mt-4">
            <TriggerField value={draft.trigger} onChange={(trigger) => set({ trigger })} />
          </div>
        </Card>

        {/* levels */}
        <Card title="Levels & size">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <NumberField
              label="Entry"
              value={draft.entry}
              invalid={missing.includes("entry")}
              onChange={(entry) => set({ entry })}
            />
            <NumberField
              label="Stop"
              tone="text-loss-text"
              value={draft.stop}
              invalid={missing.includes("stop")}
              onChange={(stop) => set({ stop })}
            />
            <NumberField
              label="Size (contracts)"
              value={draft.size}
              onChange={(size) => set({ size })}
            />
            <NumberField
              label="Risk $"
              value={draft.riskAmount}
              placeholder={autoRisk === null ? "" : `${Math.round(autoRisk)}`}
              sensitive
              onChange={(riskAmount) => set({ riskAmount })}
            />
          </div>
          <OrderFields
            symbol={draft.symbol}
            direction={draft.direction}
            orderType={draft.orderType}
            activation={draft.activation}
            alertsSet={draft.alertsSet}
            onChange={(change) => set(change)}
          />
          <div className="mt-4">
            <Labeled label="Invalidation: the idea is wrong if…">
              <Textarea
                rows={2}
                aria-invalid={missing.includes("invalidation") || undefined}
                value={draft.invalidation}
                onChange={(e) => set({ invalidation: e.target.value })}
                placeholder="15m closes below 18 020 before entry"
              />
            </Labeled>
          </div>
          <div className="mt-4">
            <TargetsEditor
              value={draft.targets}
              onChange={(targets) => set({ targets })}
              plan={{ ...levels, target: null }}
              perPoint={perPoint}
            />
            <TargetTools
              targets={draft.targets}
              onChange={(targets) => set({ targets })}
              direction={draft.direction}
              symbol={draft.symbol}
              accountId={draft.accountId}
              entry={levels.entry}
              stop={levels.stop}
            />
          </div>
          {m.error ? (
            <p className="mt-3 text-body text-loss-text">{m.error}</p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Metric
                label="Risk"
                value={m.riskPts === null ? "–" : `${fmtNumber(m.riskPts, 2)} pts`}
              />
              <Metric
                label="Reward"
                value={m.rewardPts === null ? "–" : `${fmtNumber(m.rewardPts, 2)} pts`}
              />
              <Metric label="R:R" value={m.rr === null ? "–" : `${fmtNumber(m.rr, 2)}R`} strong />
              <Metric
                label="Risk $"
                value={m.riskUsd === null ? "–" : money(-m.riskUsd)}
                tone="text-loss-text"
              />
              <Metric
                label="Reward $"
                value={m.rewardUsd === null ? "–" : money(m.rewardUsd)}
                tone="text-profit-text"
              />
            </div>
          )}
          <RuleChecks
            className="mt-3"
            planId={plan.id}
            symbol={draft.symbol}
            direction={draft.direction}
            accountId={draft.accountId}
            riskUsd={m.riskUsd}
            override={draft.riskOverride}
            onOverride={(riskOverride) => void save({ riskOverride })}
            onSplit={(usd) => set({ riskAmount: String(usd) })}
          />
          {perPoint === null && (
            <p className="mt-2 text-meta text-muted-foreground">
              No point value for {draft.symbol || "this symbol"}: enter Risk $ yourself, or set the
              multiplier in Settings.
            </p>
          )}
        </Card>

        <Card title="Confluences">
          <ConfluenceBlock
            items={draft.confluenceItems}
            horizon={draft.horizon}
            onChange={(confluenceItems) =>
              set({ confluenceItems, confluences: confluenceItems.map(confluenceLabel) })
            }
          />
        </Card>

        <Card title="Levels">
          <LevelsBlock
            levels={draft.levels}
            entry={levels.entry}
            stop={levels.stop}
            backInside={backInside}
            onChange={(next) => set({ levels: next })}
          />
        </Card>

        <Card title="Range location">
          <RangeBlock
            symbol={draft.symbol}
            direction={draft.direction}
            horizon={draft.horizon}
            plannedAt={draft.plannedAt}
            accountId={draft.accountId}
            entry={levels.entry}
            high={draft.rangeHigh}
            low={draft.rangeLow}
            tf={draft.rangeTf}
            onChange={(change) => set(change)}
          />
        </Card>

        <Card>
          <CvdField
            value={draft.cvdRead}
            direction={draft.direction}
            onChange={(cvdRead) => set({ cvdRead })}
          />
        </Card>

        <Card title="Management">
          <Labeled label="Management: partials, break-even, trailing">
            <Textarea
              rows={3}
              value={draft.management}
              onChange={(e) => set({ management: e.target.value })}
              placeholder="50% at 1R, stop to BE after PDH breaks, rest to target"
            />
          </Labeled>
          <div className="mt-4">
            <div className="mb-2 text-meta text-muted-foreground">Management steps, in order</div>
            <StepsEditor value={draft.steps} onChange={(steps) => set({ steps })} />
            <div className="mt-2">
              <ExitHint steps={draft.steps} management={draft.management} />
            </div>
          </div>
          <div className="mt-4">
            <div className="mb-2 text-meta text-muted-foreground">My hand</div>
            <MyHand
              reactions={draft.reactions}
              accountId={draft.accountId}
              onChange={(reactions) => set({ reactions })}
            />
          </div>
        </Card>

        <Card title="Screenshots">
          <Attachments type="plan" id={plan.id} />
        </Card>

        {draft.status !== "planned" && (
          <Card title="After the trade">
            <AfterField
              value={draft.whatHappened}
              onChange={(whatHappened) => set({ whatHappened })}
            />
          </Card>
        )}
      </div>

      {assisting && (
        <PlanAssistPanel
          mode="editor"
          current={draft}
          onApply={(patch) => set(patch as Partial<Draft>)}
          onClose={() => setAssisting(false)}
        />
      )}
      {executing && (
        <ExecuteFlow
          plan={plan}
          rules={rules}
          riskUsd={planMetrics({ ...levels, riskAmount: num(draft.riskAmount) }, perPoint).riskUsd}
          open
          onOpenChange={setExecuting}
          onChanged={onSaved}
          onDone={(tradeKey) => {
            setExecuting(false);
            // the server marked the plan executed and linked the trade; follow it locally so a
            // later Save in this editor doesn't undo it
            setDraft((d) => ({ ...d, status: "executed", tradeKey }));
            onSaved();
          }}
        />
      )}
      {outcome && (
        <OutcomeDialog
          status={outcome}
          onClose={() => setOutcome(null)}
          onConfirm={async (reason) => {
            await postJson(
              `/api/plans/${plan.id}`,
              { status: outcome, outcomeReason: reason },
              "PATCH",
            );
            setOutcome(null);
            onSaved();
            onFinished();
          }}
        />
      )}

      {/* in view while executing */}
      <aside className="space-y-4 lg:sticky lg:top-16 lg:self-start">
        <section className="rounded-lg border bg-card p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-title font-semibold">{draft.symbol}</span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-meta uppercase",
                draft.direction === "long"
                  ? "bg-profit/15 text-profit-text"
                  : "bg-loss/15 text-loss-text",
              )}
            >
              {draft.direction}
            </span>
            <span className="ml-auto font-mono text-body font-semibold tabular-nums">
              {m.rr === null ? "" : `${fmtNumber(m.rr, 2)}R`}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-body tabular-nums">
            <Row label="Entry" value={levels.entry} />
            <Row label="Size" value={levels.size} />
            <Row label="Stop" value={levels.stop} tone="text-loss-text" />
            <Row
              label="Risk"
              value={m.riskUsd === null ? null : money(m.riskUsd).replace("+", "")}
            />
            <Row label="Target" value={levels.target} tone="text-profit-text" />
          </dl>
          {draft.invalidation && (
            <p className="mt-3 border-t pt-2 text-meta">
              <span className="font-semibold text-loss-text">Invalid if </span>
              {draft.invalidation}
            </p>
          )}
        </section>

        <CircuitBreaker />
        <PlanRules
          rules={rules}
          strategy={strategy}
          checked={draft.checked}
          onToggle={toggleRule}
        />

        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="text-body font-semibold">Outcome</h2>
          <div className="flex flex-wrap gap-0.5 rounded-lg border p-0.5">
            {PLAN_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={draft.status === s}
                onClick={() => {
                  if (s === draft.status) return;
                  if (s === "executed" && !trade) setExecuting(true);
                  else if (s === "not_triggered" || s === "missed" || s === "cancelled")
                    setOutcome(s);
                  else void save({ status: s });
                }}
                className={cn(
                  "flex-1 whitespace-nowrap rounded-md px-2 py-1 text-meta transition-colors",
                  draft.status === s
                    ? STATUS_STYLE[s]
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {PLAN_STATUS_LABEL[s]}
              </button>
            ))}
          </div>

          {draft.status === "executed" && (
            <>
              {!trade && (
                <div className="space-y-2 rounded-lg border border-dashed p-3">
                  <p className="text-meta text-muted-foreground">
                    No trade is recorded for this plan yet. Enter your fills the same way as under
                    Add trade.
                  </p>
                  <Button size="sm" onClick={() => setExecuting(true)}>
                    <Plus /> Add execution
                  </Button>
                </div>
              )}

              {trade && actual && (
                <div className="space-y-1.5 rounded-lg bg-muted/60 p-3 text-meta">
                  <div className="grid grid-cols-3 gap-1 text-muted-foreground">
                    <span />
                    <span>Plan</span>
                    <span>Actual</span>
                  </div>
                  <Compare
                    label="Direction"
                    plan={draft.direction}
                    actual={trade.direction}
                    bad={!actual.sameDirection}
                  />
                  <Compare
                    label="Entry"
                    plan={levels.entry}
                    actual={trade.avgEntry}
                    bad={(actual.entrySlip ?? 0) > 0}
                  />
                  <Compare
                    label="Stop"
                    plan={levels.stop}
                    actual={trade.stopLoss}
                    bad={actual.stopMoved}
                  />
                  <Compare label="Exit" plan={levels.target} actual={trade.avgExit} />
                  <Compare
                    label="Size"
                    plan={levels.size}
                    actual={trade.quantity}
                    bad={(actual.sizeDiff ?? 0) > 0}
                  />
                  <div className="flex items-center justify-between border-t pt-1.5 font-mono text-body font-semibold">
                    <span className={pnlClass(trade.netPnl)}>{money(trade.netPnl)}</span>
                    {actual.r !== null && (
                      <span className={pnlClass(actual.r)}>
                        {actual.r > 0 ? "+" : ""}
                        {fmtNumber(actual.r, 2)}R
                      </span>
                    )}
                  </div>
                  <Link
                    href={`/trades/${encodeURIComponent(trade.key)}`}
                    className="inline-flex items-center gap-1 text-link hover:underline"
                  >
                    Open trade <ArrowUpRight className="size-3" />
                  </Link>
                </div>
              )}

              <div>
                <div className="mb-1.5 text-meta text-muted-foreground">
                  Did you follow the plan?
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[true, false].map((v) => (
                    <button
                      key={String(v)}
                      type="button"
                      aria-pressed={draft.followedPlan === v}
                      onClick={() =>
                        void save({ followedPlan: draft.followedPlan === v ? null : v })
                      }
                      className={cn(
                        "rounded-lg border py-1.5 text-body transition-colors",
                        draft.followedPlan === v
                          ? v
                            ? "border-profit bg-profit/15 text-profit-text"
                            : "border-loss bg-loss/15 text-loss-text"
                          : "hover:bg-accent",
                      )}
                    >
                      {v ? "Followed" : "Broke it"}
                    </button>
                  ))}
                </div>
                {draft.followedPlan === false && (trade?.netPnl ?? 0) > 0 && (
                  <p className="mt-2 text-meta text-loss-text">
                    Broke the plan and got paid: the most dangerous trade there is. Tag the mistake.
                  </p>
                )}
                {draft.followedPlan === true && (trade?.netPnl ?? 0) < 0 && (
                  <p className="mt-2 text-meta text-profit-text">
                    Plan followed, trade lost: still a good trade. Nothing to fix.
                  </p>
                )}
              </div>
            </>
          )}

          {draft.status !== "planned" && (
            <Labeled label="Review: what would you do differently?">
              <Textarea
                rows={3}
                value={draft.review}
                onChange={(e) => set({ review: e.target.value })}
              />
            </Labeled>
          )}
        </section>

        {error && (
          <p role="alert" className="text-body text-loss-text">
            {error}
          </p>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => void remove()}
        >
          <Trash2 /> Delete plan
        </Button>
      </aside>
    </div>
  );
}

function Card({
  title,
  action,
  children,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border bg-card p-4">
      {title && (
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-meta text-muted-foreground">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-meta text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  tone,
  placeholder,
  invalid,
  sensitive = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  tone?: string;
  placeholder?: string;
  invalid?: boolean;
  sensitive?: boolean;
}) {
  return (
    <Labeled label={label}>
      <MonetaryField sensitive={sensitive}>
        <input
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "h-9 w-full rounded-md border bg-background px-2 font-mono text-body tabular-nums aria-[invalid=true]:border-[var(--danger-text)]",
            tone,
          )}
        />
      </MonetaryField>
    </Labeled>
  );
}

function Metric({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: string;
  strong?: boolean;
}) {
  return (
    <div className={cn("rounded-lg bg-muted px-3 py-1.5", strong && "bg-accent")}>
      <div className="text-meta text-muted-foreground">{label}</div>
      <div
        className={cn(
          "font-mono text-body font-semibold tabular-nums",
          value !== "–" && tone,
          strong && "text-foreground",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string | null;
  tone?: string;
}) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="font-sans text-meta text-muted-foreground">{label}</dt>
      <dd className={cn(value !== null && tone)}>{value ?? "–"}</dd>
    </div>
  );
}

function Compare({
  label,
  plan,
  actual,
  bad,
}: {
  label: string;
  plan: number | string | null;
  actual: number | string | null;
  bad?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-1 font-mono tabular-nums">
      <span className="font-sans text-muted-foreground">{label}</span>
      <span>{plan ?? "–"}</span>
      <span className={cn(bad && "text-loss-text")}>
        {actual ?? "–"}
        {bad && <span className="ml-1 font-sans text-meta"> ≠ plan</span>}
      </span>
    </div>
  );
}

function Chip({
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "rounded-md border px-3 py-1 text-meta transition-colors hover:bg-accent",
        active &&
          "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground hover:bg-[var(--selected-bg)]",
        className,
      )}
      {...props}
    />
  );
}
