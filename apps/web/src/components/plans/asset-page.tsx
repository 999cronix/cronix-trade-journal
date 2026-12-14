"use client";

import { useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Attachments } from "@/components/attachments";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  assetFor,
  assetsFor,
  OTHER_KEY,
  periodDate,
  periodKey,
  shiftPeriod,
  type Horizon,
  type OutlookAsset,
} from "@/lib/outlook-assets";
import { MARKET_PHASES, PLAN_STATUS_LABEL, planMetrics } from "@/lib/trade-plan";
import { cn } from "@/lib/utils";
import { useAutosave } from "@/lib/use-autosave";
import { postJson, useApi } from "@/lib/use-api";
import { DirectionBadge } from "./direction-badge";
import { useConfirm } from "@/components/ui/use-confirm";
import { NewsToday } from "./news-today";
import { OutlookAssetCard, type OutlookStructure } from "./outlook-asset";
import type { PlanListItem } from "./types";

/** One asset for one period: chart and context on the left, its plans on the right. */
export function AssetPage({
  asset,
  horizon,
  period,
  extra,
  plans,
  onOpenPlan,
  onNewPlan,
  onPeriod,
  onChanged,
  onBack,
}: {
  asset: string;
  horizon: Horizon;
  /** The day (daily) or ISO week (weekly) being viewed; past ones are the saved history. */
  period: string;
  extra: OutlookAsset[];
  plans: PlanListItem[];
  onOpenPlan: (id: string) => void;
  /** Creates a plan; it starts with the market phase set here. */
  onNewPlan: (marketPhase: string) => void;
  onPeriod: (period: string) => void;
  onChanged: () => void;
  onBack: () => void;
}) {
  const label = assetsFor("weekly", extra).find((a) => a.key === asset)?.label ?? "Other";
  const current = periodKey(horizon, new Date());
  const isCurrent = period === current;
  const today = periodKey("daily", new Date());
  const { data, error } = useApi<{
    outlook: OutlookStructure & { context: string; marketPhase: string };
  }>(`/api/outlooks?asset=${encodeURIComponent(asset)}&horizon=${horizon}&period=${period}`);
  const outlookId = data?.outlook.id ?? null;
  // typed text is kept per outlook, so switching asset or period shows that note's saved text
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const context = draft && draft.id === outlookId ? draft.text : (data?.outlook.context ?? "");
  const { save, status } = useAutosave("/api/outlooks", "PUT");
  const [phaseDraft, setPhaseDraft] = useState<{ id: string; phase: string } | null>(null);
  const phase =
    phaseDraft && phaseDraft.id === outlookId
      ? phaseDraft.phase
      : (data?.outlook.marketPhase ?? "");
  const setPhase = (next: string) => {
    if (!outlookId) return;
    setPhaseDraft({ id: outlookId, phase: next });
    save({ id: outlookId, marketPhase: next });
  };

  const forAsset = plans.filter((p) => assetFor(p.symbol, extra) === asset);
  // today: what is still open; a past period: everything planned in it, whatever became of it
  const here = isCurrent
    ? forAsset.filter((p) => p.status === "planned" && p.horizon === horizon)
    : forAsset.filter(
        (p) => p.horizon === horizon && periodKey(horizon, new Date(p.plannedAt)) === period,
      );
  const elsewhere = isCurrent
    ? forAsset.filter((p) => p.status === "planned" && p.horizon !== horizon)
    : [];

  const { ask, dialog } = useConfirm();
  const [actionError, setActionError] = useState("");
  const remove = async (plan: PlanListItem) => {
    const ok = await ask({
      title: "Delete plan?",
      description: `“${plan.title || "Untitled"}” and its screenshots are removed. This cannot be undone.`,
      confirm: "Delete plan",
    });
    if (!ok) return;
    setActionError("");
    try {
      await postJson(`/api/plans/${plan.id}`, undefined, "DELETE");
      onChanged();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not delete the plan. Try again.",
      );
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      {dialog}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft /> Outlook
        </Button>
        <h2 className="text-heading font-semibold">{label}</h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={horizon === "weekly" ? "Previous week" : "Previous day"}
            onClick={() => onPeriod(shiftPeriod(horizon, period, -1))}
          >
            <ChevronLeft />
          </Button>
          <span className="min-w-36 text-center text-body text-muted-foreground">
            {horizon === "weekly" ? `Week ${period}` : dayLabel(period)}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={horizon === "weekly" ? "Next week" : "Next day"}
            disabled={isCurrent}
            onClick={() => onPeriod(shiftPeriod(horizon, period, 1))}
          >
            <ChevronRight />
          </Button>
          {!isCurrent && (
            <Button variant="outline" size="sm" onClick={() => onPeriod(current)}>
              {horizon === "weekly" ? "This week" : "Today"}
            </Button>
          )}
        </div>
      </div>
      <NewsToday compact />
      {(error || actionError) && (
        <p role="alert" className="text-body text-loss-text">
          {error || actionError}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-4">
          <section aria-label="Chart" className="rounded-lg border bg-card p-3">
            {outlookId && <Attachments type="outlook" id={outlookId} large />}
          </section>
          <section className="space-y-2 rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="outlook-context" className="text-body">
                Context
              </label>
              <span aria-live="polite" className="text-meta text-muted-foreground">
                {status}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-meta text-muted-foreground">Market</span>
              {MARKET_PHASES.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={phase === p}
                  disabled={!outlookId}
                  onClick={() => setPhase(phase === p ? "" : p)}
                  className={cn(
                    "rounded-md border px-3 py-1 text-meta transition-colors",
                    phase === p
                      ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
            <Textarea
              id="outlook-context"
              rows={6}
              value={context}
              disabled={!outlookId}
              placeholder="Structure, levels and bias for this period"
              onChange={(e) => {
                if (!outlookId) return;
                setDraft({ id: outlookId, text: e.target.value });
                save({ id: outlookId, context: e.target.value });
              }}
            />
          </section>
          {data && <OutlookAssetCard key={data.outlook.id} asset={asset} outlook={data.outlook} />}
        </div>

        <section aria-label="Plans" className="space-y-2 lg:sticky lg:top-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-body font-semibold">Trade plans</h3>
            {asset !== OTHER_KEY && isCurrent && (
              <Button size="sm" onClick={() => onNewPlan(phase)}>
                <Plus /> New plan
              </Button>
            )}
          </div>
          {here.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-body text-muted-foreground">
              {isCurrent
                ? "No plans yet. Write the idea once, calmly, so at the chart you only execute."
                : "No plans were made in this period."}
            </p>
          )}
          {here.map((plan) => (
            <PlanRow
              key={plan.id}
              plan={plan}
              stale={isCurrent && periodKey("daily", new Date(plan.plannedAt)) < today}
              onOpen={() => onOpenPlan(plan.id)}
              onDelete={() => void remove(plan)}
            />
          ))}
          {elsewhere.length > 0 && (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-body text-muted-foreground">
                Other horizon ({elsewhere.length})
              </summary>
              <div className="mt-2 space-y-2">
                {elsewhere.map((plan) => (
                  <PlanRow
                    key={plan.id}
                    plan={plan}
                    stale={false}
                    onOpen={() => onOpenPlan(plan.id)}
                    onDelete={() => void remove(plan)}
                  />
                ))}
              </div>
            </details>
          )}
        </section>
      </div>
    </div>
  );
}

function PlanRow({
  plan,
  stale,
  onOpen,
  onDelete,
}: {
  plan: PlanListItem;
  stale: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const rr = planMetrics(plan, null).rr;
  return (
    <div className="flex items-center gap-1 rounded-lg border bg-card transition-colors hover:border-[var(--border-strong)]">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 p-3 text-left"
      >
        <DirectionBadge direction={plan.direction} />
        <span className="min-w-0 flex-1 truncate text-body">{plan.title || "Untitled"}</span>
        <span className="font-mono text-meta tabular-nums text-muted-foreground">
          {rr != null ? `${rr.toFixed(1)}R` : "—"}
        </span>
        {plan.status !== "planned" && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-meta text-muted-foreground">
            {PLAN_STATUS_LABEL[plan.status]}
          </span>
        )}
        {stale && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-meta text-warn-text">Stale</span>
        )}
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="mr-1 text-muted-foreground hover:text-loss-text"
        aria-label={`Delete ${plan.title || "untitled plan"}`}
        onClick={onDelete}
      >
        <Trash2 />
      </Button>
    </div>
  );
}

const dayLabel = (period: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(periodDate("daily", period));
