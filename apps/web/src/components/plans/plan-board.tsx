"use client";

import { useMemo, useState } from "react";
import { ClipboardList, ImageIcon, Search } from "lucide-react";
import {
  PLAN_STATUS_LABEL,
  planMatches,
  planMetrics,
  pointValue,
  type PlanStatus,
} from "@/lib/trade-plan";
import { cn, fmtNumber, pnlClass } from "@/lib/utils";
import { CircuitBreaker } from "@/components/circuit-breaker";
import { NewsWeekBar } from "@/components/news-week";
import { PlanOutcome } from "./plan-outcome";
import { STATUS_FRAME, STATUS_STYLE } from "./status";
import { StatusIcon } from "./status-icon";
import { PlanRules } from "./plan-rules";
import type { PlanListItem, Playbook } from "./types";
import { useMoney } from "@/lib/use-money";

const TABS: { value: PlanStatus | "all"; label: string }[] = [
  { value: "planned", label: PLAN_STATUS_LABEL.planned },
  { value: "executed", label: PLAN_STATUS_LABEL.executed },
  { value: "not_triggered", label: PLAN_STATUS_LABEL.not_triggered },
  { value: "missed", label: PLAN_STATUS_LABEL.missed },
  { value: "cancelled", label: PLAN_STATUS_LABEL.cancelled },
  { value: "all", label: "All" },
];

/** Plans overview: standing rules, search, status tabs and a card per plan. */
export function PlanBoard({
  plans,
  rules,
  multipliers,
  playbooks,
  onOpen,
  onChanged,
  onRulesSaved,
}: {
  plans: PlanListItem[];
  rules: string[];
  multipliers: Record<string, number>;
  playbooks: Playbook[];
  onOpen: (id: string) => void;
  onChanged: () => void;
  onRulesSaved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<PlanStatus | "all">("planned");
  const strategyName = (id: string | null) => playbooks.find((p) => p.id === id)?.name ?? "";

  const found = plans.filter((p) => planMatches(p, query, strategyName(p.playbookId)));
  const shown = found.filter((p) => tab === "all" || p.status === tab);
  const count = (status: PlanStatus | "all") =>
    found.filter((p) => status === "all" || p.status === status).length;

  const stats = useMemo(() => {
    const executed = plans.filter((p) => p.status === "executed");
    const judged = executed.filter((p) => p.followedPlan !== null);
    const rrs = plans
      .map((p) => planMetrics(p, pointValue(p.symbol, multipliers)).rr)
      .filter((rr): rr is number => rr !== null);
    return {
      open: plans.filter((p) => p.status === "planned").length,
      executed: executed.length,
      followed: judged.length
        ? (judged.filter((p) => p.followedPlan).length / judged.length) * 100
        : null,
      rr: rrs.length ? rrs.reduce((a, b) => a + b, 0) / rrs.length : null,
    };
  }, [plans, multipliers]);

  return (
    <div className="space-y-4 p-4">
      <NewsWeekBar />
      <PlanRules rules={rules} onSaved={onRulesSaved} />
      <CircuitBreaker panel />

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Open plans" value={String(stats.open)} />
        <Stat label="Executed" value={String(stats.executed)} />
        <Stat
          label="Plan followed"
          value={stats.followed === null ? "–" : `${Math.round(stats.followed)}%`}
          hint="Executed plans you marked as followed"
        />
        <Stat
          label="Avg planned R:R"
          value={stats.rr === null ? "–" : `${fmtNumber(stats.rr, 2)}R`}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            spellCheck={false}
            aria-label="Search plans"
            placeholder="Search symbol, setup, confluence, scenario…"
            value={query}
            onChange={(e) => {
              // starting a search looks through every status, so a plan is always findable
              if (!query.trim() && e.target.value.trim()) setTab("all");
              setQuery(e.target.value);
            }}
            className="h-9 w-full rounded-md border bg-background pl-8 pr-2 text-body"
          />
        </div>
        <div className="flex flex-wrap rounded-lg border p-0.5">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={tab === t.value}
              onClick={() => setTab(t.value)}
              className={cn(
                "rounded-md px-3 py-1 text-body transition-colors",
                tab === t.value
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              <span className="ml-1.5 font-mono text-meta">{count(t.value)}</span>
            </button>
          ))}
        </div>
      </div>

      {shown.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <PlanCard
              key={p.id}
              plan={p}
              strategy={strategyName(p.playbookId)}
              perPoint={pointValue(p.symbol, multipliers)}
              rules={rules}
              onOpen={() => onOpen(p.id)}
              onChanged={onChanged}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-center text-body text-muted-foreground">
          <ClipboardList className="size-6" />
          {plans.length === 0
            ? "No plans yet. Write the plan before the trade, then execute it."
            : "No plans match. Clear the search or pick another tab."}
        </div>
      )}
    </div>
  );
}

function PlanCard({
  plan,
  strategy,
  perPoint,
  rules,
  onOpen,
  onChanged,
}: {
  plan: PlanListItem;
  strategy: string;
  perPoint: number | null;
  rules: string[];
  onOpen: () => void;
  onChanged: () => void;
}) {
  const money = useMoney();
  const m = planMetrics(plan, perPoint);
  const long = plan.direction === "long";
  const thesis = plan.thesis.replace(/[#*_>`[\]]/g, "").trim();
  // the imported trade's P&L wins over a hand-entered result
  const pnl = plan.tradePnl;
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border-2 bg-card transition-colors hover:border-[var(--border-strong)]",
        STATUS_FRAME[plan.status],
      )}
    >
      <div className="group relative flex flex-1 flex-col">
        <div className="flex flex-1 flex-col text-left">
          <div className="relative aspect-[16/7] w-full bg-muted">
            {plan.cover ? (
              <img
                src={`/api/attachments/${plan.cover}`}
                alt=""
                className="size-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
              />
            ) : (
              <div className="flex size-full items-center justify-center text-muted-foreground/40">
                <ImageIcon className="size-6" />
              </div>
            )}
            <span className="absolute left-2 top-2 rounded-md bg-card">
              <span
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-1 text-meta",
                  STATUS_STYLE[plan.status],
                )}
              >
                <StatusIcon status={plan.status} />
                {PLAN_STATUS_LABEL[plan.status]}
              </span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-2 p-3">
            <div className="flex items-center gap-2">
              <span className="text-title font-semibold">{plan.symbol}</span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-meta uppercase",
                  long ? "bg-profit/15 text-profit-text" : "bg-loss/15 text-loss-text",
                )}
              >
                {plan.direction}
              </span>
              {plan.timeframe && (
                <span className="font-mono text-meta text-muted-foreground">{plan.timeframe}</span>
              )}
              <span className="ml-auto text-meta text-muted-foreground">
                {new Date(plan.plannedAt).toLocaleString(undefined, {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
            {strategy && <div className="-mt-1 text-meta text-muted-foreground">{strategy}</div>}
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted/60 px-2 py-1.5 text-meta">
              <Level label="Entry" value={plan.entry} />
              <Level label="Stop" value={plan.stop} tone="text-loss-text" />
              <Level label="Target" value={plan.target} tone="text-profit-text" />
            </div>
            <p className="line-clamp-2 min-h-8 text-meta text-muted-foreground">
              {thesis || "No thesis yet."}
            </p>
            {plan.outcomeReason && (
              <p className="line-clamp-2 text-meta">
                <span className="font-semibold">Reason: </span>
                {plan.outcomeReason}
              </p>
            )}
            {plan.confluences.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {plan.confluences.slice(0, 5).map((c) => (
                  <span key={c} className="rounded border px-1.5 py-px text-meta">
                    {c}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-auto flex items-center gap-3 border-t pt-2 font-mono text-meta tabular-nums">
              <span>{m.rr === null ? "–" : `${fmtNumber(m.rr, 2)}R`}</span>
              <span className="text-muted-foreground">
                risk {m.riskUsd === null ? "–" : money(m.riskUsd).replace("+", "")}
              </span>
              {plan.status === "planned" && rules.length > 0 && (
                <span className="ml-auto text-muted-foreground">
                  {rules.filter((r) => plan.checked.includes(r)).length}/{rules.length} rules
                </span>
              )}
              {pnl !== null && (
                <span className={cn("ml-auto font-semibold", pnlClass(pnl))}>{money(pnl)}</span>
              )}
              {plan.followedPlan !== null && (
                <span className={plan.followedPlan ? "text-profit-text" : "text-loss-text"}>
                  {plan.followedPlan ? "followed" : "broken"}
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${plan.symbol} ${plan.direction} plan${plan.title ? `: ${plan.title}` : ""}`}
          className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      </div>
      <PlanOutcome plan={plan} onChanged={onChanged} />
    </div>
  );
}

function Level({ label, value, tone }: { label: string; value: number | null; tone?: string }) {
  return (
    <div>
      <div className="text-meta text-muted-foreground">{label}</div>
      <div className={cn("font-mono tabular-nums", value !== null && tone)}>{value ?? "–"}</div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2" title={hint}>
      <div className="text-meta text-muted-foreground">{label}</div>
      <div className="font-mono text-title font-semibold tabular-nums">{value}</div>
    </div>
  );
}
