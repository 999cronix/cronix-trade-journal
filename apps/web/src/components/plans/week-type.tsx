"use client";

import { useState } from "react";
import { CalendarRange, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { fmtPct } from "@/lib/rulebook";
import { useRulebook } from "@/lib/use-rulebook";
import { postJson, useApi } from "@/lib/use-api";
import {
  isReducedWeek,
  joinWeekTypes,
  weekChipLabel,
  weekHints,
  WEEK_TYPES,
  type WeekTypeId,
} from "@/lib/week-plan";
import { cn } from "@/lib/utils";

export interface WeekPlanPayload {
  plan: {
    weekStart: string;
    types: WeekTypeId[];
    riskPct: number | null;
    maxTrades: number | null;
    note: string;
  };
  suggested: WeekTypeId[];
}

/** This week's type, risk and trade cap (WB-24). */
export const useWeekPlan = () => useApi<WeekPlanPayload>("/api/week-plans");

const parseNumber = (s: string) => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() === "" ? null : Number.isFinite(n) ? n : undefined;
};

/**
 * Short chip for the plan editor: "NFP week · 0.5 % · max 3 trades". Nothing in a normal week
 * without its own risk.
 */
export function WeekChip() {
  const { data } = useWeekPlan();
  if (!data) return null;
  const { types, riskPct, maxTrades } = data.plan;
  const label = weekChipLabel(types);
  if (!label && riskPct === null && maxTrades === null) return null;
  const parts = [
    label || "This week",
    riskPct !== null ? fmtPct(riskPct) : null,
    maxTrades !== null ? `max ${maxTrades} ${maxTrades === 1 ? "trade" : "trades"}` : null,
  ].filter(Boolean);
  return (
    <p className="inline-flex flex-wrap items-center gap-2 rounded-md border border-warn-border bg-warn-bg px-2.5 py-1 text-meta text-foreground">
      <CalendarRange className="size-3.5 text-warn-text" aria-hidden />
      {parts.join(" · ")}
      {types.includes("nfp") && <span>· reversal window Tue or Thu, wider stops</span>}
    </p>
  );
}

/** Weekly outlook header: the week type, its risk and trade cap, and what the PDFs say about it. */
export function WeekType() {
  const { data, refresh, error } = useWeekPlan();
  const { data: rb } = useRulebook();
  const [saveError, setSaveError] = useState("");
  const [risk, setRisk] = useState<string | null>(null);
  const [trades, setTrades] = useState<string | null>(null);
  if (!data) return error ? <p className="text-meta text-danger-text">{error}</p> : null;
  const { plan, suggested } = data;

  const save = async (body: Record<string, unknown>) => {
    setSaveError("");
    try {
      await postJson("/api/week-plans", { weekStart: plan.weekStart, ...body }, "PUT");
      refresh();
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Could not save the week. Try again.");
    }
  };
  const toggle = (id: WeekTypeId) => {
    const on = plan.types.includes(id);
    const next =
      id === "normal" ? [] : on ? plan.types.filter((t) => t !== id) : [...plan.types, id];
    void save({ types: joinWeekTypes(next) === "normal" ? ["normal"] : next });
  };
  const commit = (field: "riskPct" | "maxTrades", raw: string) => {
    const n = parseNumber(raw);
    if (n === undefined) {
      setSaveError("Enter a number.");
      return;
    }
    void save({ [field]: n });
  };

  const hints = weekHints(plan.types);
  const missing = suggested.filter((s) => !plan.types.includes(s));
  const reduced = isReducedWeek(plan.types);
  const eventDay = rb?.status.eventDay ?? false;
  const eventSize =
    rb && rb.rulebook.eventDay.noAnnouncementCandle
      ? fmtPct(rb.rulebook.reducedRiskPct * rb.rulebook.eventDay.sizeFactor)
      : null;

  return (
    <section aria-label="Week type" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarRange className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-body font-semibold">Week type</h2>
        <span className="text-meta text-muted-foreground">Week of {plan.weekStart}</span>
      </div>
      {eventDay && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md border border-warn-border bg-warn-bg px-3 py-2 text-body"
        >
          <TriangleAlert className="size-4 shrink-0 text-warn-text" aria-hidden />
          Event day: no trade on the announcement candle
          {eventSize ? `, half size (${eventSize} or less)` : ""}.
        </p>
      )}
      <div role="group" aria-label="Week type" className="flex flex-wrap gap-1.5">
        {WEEK_TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={plan.types.includes(t.id)}
            onClick={() => toggle(t.id)}
            className={cn(
              "rounded-md border px-3 py-1 text-meta transition-colors focus-ring",
              plan.types.includes(t.id)
                ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
          Calendar suggests:{" "}
          {missing.map((m) => WEEK_TYPES.find((t) => t.id === m)?.label).join(", ")}
          <button
            type="button"
            onClick={() =>
              void save({ types: [...plan.types.filter((t) => t !== "normal"), ...missing] })
            }
            className="rounded-md px-2 py-0.5 text-link underline-offset-4 hover:underline focus-ring"
          >
            Use
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-meta text-muted-foreground">
          Risk for this week (%)
          <Input
            inputMode="decimal"
            className="w-28"
            placeholder={reduced && rb ? String(rb.rulebook.reducedRiskPct) : "optional"}
            value={risk ?? (plan.riskPct === null ? "" : String(plan.riskPct))}
            onChange={(e) => setRisk(e.target.value)}
            onBlur={() => {
              if (risk !== null) commit("riskPct", risk);
              setRisk(null);
            }}
          />
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground">
          Max trades this week
          <Input
            inputMode="numeric"
            className="w-28"
            placeholder="optional"
            value={trades ?? (plan.maxTrades === null ? "" : String(plan.maxTrades))}
            onChange={(e) => setTrades(e.target.value)}
            onBlur={() => {
              if (trades !== null) commit("maxTrades", trades);
              setTrades(null);
            }}
          />
        </label>
        {reduced && (
          <p className="pb-1.5 text-meta text-muted-foreground">
            Plans use the reduced risk{rb ? ` (${fmtPct(rb.rulebook.reducedRiskPct)})` : ""} this
            week unless you set a risk here.
          </p>
        )}
      </div>
      {hints.map((h) => (
        <p
          key={h.text}
          className="rounded-md border border-warn-border bg-warn-bg px-3 py-2 text-body"
        >
          {h.text}
        </p>
      ))}
      {saveError && (
        <p role="alert" className="text-meta text-danger-text">
          {saveError}
        </p>
      )}
    </section>
  );
}
