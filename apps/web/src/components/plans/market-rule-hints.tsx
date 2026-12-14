"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, ScrollText } from "lucide-react";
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
  activeRules,
  assetLabel,
  evaluateMarketRules,
  hintLine,
  observationLabel,
  PAIRS,
  STATE_LISTS,
  stateLabel,
  stripLine,
  type MarketRule,
  type RuleEffect,
  type RuleStatus,
  type StateOption,
} from "@/lib/market-rules";
import { assetFor, periodKey, type Horizon, type OutlookAsset } from "@/lib/outlook-assets";
import { postJson, useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { useAutosave } from "@/lib/use-autosave";

export interface RuleRow extends MarketRule {
  status: RuleStatus;
  decidedAt: string | null;
  decisionNote: string;
  seen: number;
  worked: number;
}
export interface MarketRulesPayload {
  rules: RuleRow[];
  states: Record<string, string>;
  wyckoff: Record<string, { phase: string; backInside: boolean }>;
  /** The "valid until" sentence of the newest outlook of each asset. */
  validUntil: Record<string, string>;
  drafts: number;
}

/** The rules, their status and track record, and the states Felix set. */
export const useMarketRules = () => useApi<MarketRulesPayload>("/api/market-rules");

const ICON: Record<RuleEffect, typeof Minus> = {
  tailwind: ArrowUpRight,
  headwind: ArrowDownRight,
  neutral: Minus,
};

/** Chips of a fixed state list; a second tap on the chosen chip clears it. */
export function StateChips({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: StateOption[];
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          disabled={disabled}
          onClick={() => onChange(value === o.id ? "" : o.id)}
          className={cn(
            "rounded-md border px-3 py-1 text-meta transition-colors focus-ring",
            value === o.id
              ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Under the plan header: the approved market rules that fit this symbol and direction. Only a
 * hint, never a gate. Shows nothing without a set state, an approved rule or a crypto plan.
 */
export function MarketRuleHints({
  symbol,
  direction,
  horizon,
}: {
  symbol: string;
  direction: "long" | "short";
  horizon: Horizon;
}) {
  const { data, refresh } = useMarketRules();
  const { data: extraData } = useApi<{ assets: OutlookAsset[] }>("/api/outlook-assets");
  const [error, setError] = useState("");
  const extra = useMemo(() => extraData?.assets ?? [], [extraData]);
  const assetKey = assetFor(symbol, extra);
  const hints = useMemo(() => {
    if (!data) return [];
    const status = Object.fromEntries(data.rules.map((r) => [r.id, r.status]));
    const wyckoff = data.wyckoff[assetKey]?.phase;
    const states = { ...data.states, ...(wyckoff ? { WYCKOFF: wyckoff } : {}) };
    return evaluateMarketRules(
      data.rules,
      { states, status },
      {
        symbol,
        direction,
        horizon,
        extra,
      },
    ).map((h) => {
      const row = data.rules.find((r) => r.id === h.ruleId);
      return { ...h, seen: row?.seen ?? 0, worked: row?.worked ?? 0 };
    });
  }, [data, assetKey, symbol, direction, horizon, extra]);
  const backInside = data?.wyckoff[assetKey]?.backInside ?? false;
  const validUntil = data?.validUntil[assetKey] ?? "";
  if (!hints.length && !backInside && !validUntil) return null;

  const record = async (ruleId: string, kind: "seen" | "worked") => {
    setError("");
    try {
      await postJson("/api/market-rules/obs", { ruleId, symbol, kind });
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    }
  };

  return (
    <section aria-label="Market rule hints" className="space-y-1.5">
      {validUntil && (
        <p className="rounded-lg border bg-card px-3 py-2 text-body">
          <span className="text-muted-foreground">Outlook valid until:</span> {validUntil}
        </p>
      )}
      {hints.map((h) => {
        const line = hintLine(h);
        if (!line) return null;
        const Icon = ICON[h.effect];
        return (
          <div
            key={h.ruleId}
            className={cn(
              "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-body",
              h.effect === "headwind"
                ? "border-warn-border bg-warn-bg text-foreground"
                : "bg-card text-foreground",
            )}
          >
            <Icon
              className={cn(
                "size-4 shrink-0",
                h.effect === "headwind" ? "text-warn-text" : "text-muted-foreground",
              )}
              aria-hidden
            />
            <span className="min-w-0 flex-1" title={`${h.text}`}>
              {line}
            </span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => void record(h.ruleId, "seen")}>
                I saw this
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void record(h.ruleId, "worked")}>
                It worked
              </Button>
            </span>
          </div>
        );
      })}
      {backInside && (
        <p className="rounded-lg border bg-card px-3 py-2 text-body">
          Back inside the previous HTF range: mark the cluster .236 Fib + Previous Range High +
          Previous Range POC as the main rejection (short) or take-profit (long) zone.
        </p>
      )}
      {error && (
        <p role="alert" className="text-meta text-danger-text">
          {error}
        </p>
      )}
      <p className="text-meta text-muted-foreground">
        Hints from rules you approved. They never block a plan and are no entry signal.
      </p>
    </section>
  );
}

/** One pair or stablecoin lens (no card in the grid): its state is saved on the week's outlook. */
function PairRow({ pairKey, label }: { pairKey: string; label: string }) {
  const period = periodKey("weekly", new Date());
  const { data, refresh } = useApi<{ outlook: { id: string; state: string } }>(
    `/api/outlooks?asset=${encodeURIComponent(pairKey)}&horizon=weekly&period=${period}`,
  );
  const { save, status } = useAutosave("/api/outlooks", "PUT", refresh);
  const [draft, setDraft] = useState<{ id: string; state: string } | null>(null);
  const id = data?.outlook.id ?? null;
  const value = draft && draft.id === id ? draft.state : (data?.outlook.state ?? "");
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body">{label}</span>
        <span aria-live="polite" className="text-meta text-muted-foreground">
          {status}
        </span>
      </div>
      <StateChips
        label={`${label} state`}
        options={STATE_LISTS[pairKey] ?? []}
        value={value}
        disabled={!id}
        onChange={(next) => {
          if (!id) return;
          setDraft({ id, state: next });
          save({ id, state: next });
        }}
      />
    </div>
  );
}

/** Weekly outlook: the approved rules in force, the pairs panel and the review button. */
export function MarketRulesPanel({ showPairs }: { showPairs: boolean }) {
  const { data, refresh } = useMarketRules();
  const [reviewing, setReviewing] = useState(false);
  if (!data) return null;
  const status = Object.fromEntries(data.rules.map((r) => [r.id, r.status]));
  const active = activeRules(data.rules, data.states, status);
  return (
    <section aria-label="Market rules" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ScrollText className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-body font-semibold">Market rules</h2>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => setReviewing(true)}>
          Review market rules ({data.drafts} {data.drafts === 1 ? "draft" : "drafts"})
        </Button>
      </div>
      {active.length === 0 ? (
        <p className="text-meta text-muted-foreground">
          No approved rule applies. Set a state on an asset card, and approve a rule under Review
          market rules.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {active.map((rule) => {
            const row = data.rules.find((r) => r.id === rule.id)!;
            return (
              <li
                key={rule.id}
                className="text-body"
                title={`If ${assetLabel(rule.if.asset)} is ${stateLabel(rule.if.asset, rule.if.state)}`}
              >
                {stripLine(rule, row.seen, row.worked)}
              </li>
            );
          })}
        </ul>
      )}
      {showPairs && (
        <details className="rounded-md border p-3" open>
          <summary className="cursor-pointer text-body font-semibold">Pairs and risk mood</summary>
          <div className="mt-3 space-y-3">
            {PAIRS.map((p) => (
              <PairRow key={p.key} pairKey={p.key} label={p.label} />
            ))}
            <p className="text-meta text-muted-foreground">
              A state older than 14 days counts as not set.
            </p>
          </div>
        </details>
      )}
      {reviewing && (
        <ReviewDialog rules={data.rules} onClose={() => setReviewing(false)} onChanged={refresh} />
      )}
    </section>
  );
}

function ReviewDialog({
  rules,
  onClose,
  onChanged,
}: {
  rules: RuleRow[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const decide = async (id: string, status: RuleStatus) => {
    setError("");
    try {
      await postJson("/api/market-rules", { ruleId: id, status, note: notes[id] ?? "" }, "PUT");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    }
  };
  const order: Record<RuleStatus, number> = { draft: 0, approved: 1, rejected: 2 };
  const sorted = [...rules].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review market rules</DialogTitle>
          <DialogDescription>
            Stefan&apos;s statements, tied to a date, not tested. A rule shows nothing until you
            approve it.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-meta text-danger-text">
            {error}
          </p>
        )}
        <ul className="space-y-3">
          {sorted.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-body font-semibold">{r.id}</span>
                <span className="rounded-md border px-2 py-0.5 text-meta text-muted-foreground">
                  {r.status}
                  {r.decidedAt ? ` · ${r.decidedAt.slice(0, 10)}` : ""}
                </span>
                <span className="ml-auto text-meta text-muted-foreground">
                  {r.source.ref} · {observationLabel(r.seen, r.worked)}
                </span>
              </div>
              <p className="text-body">{r.text}</p>
              <p className="text-meta text-muted-foreground">
                If {assetLabel(r.if.asset)}: {stateLabel(r.if.asset, r.if.state)} →{" "}
                {r.then.map((t) => `${t.group} ${t.direction}: ${t.effect}`).join("; ")}. {r.note}
              </p>
              <p className="text-meta text-muted-foreground">
                States of {assetLabel(r.if.asset)}:{" "}
                {(STATE_LISTS[r.if.asset] ?? []).map((s) => s.label).join(" / ")}
              </p>
              {r.decisionNote && (
                <p className="text-meta text-muted-foreground">Your note: {r.decisionNote}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label={`Note for ${r.id}`}
                  placeholder="Note (optional)"
                  maxLength={500}
                  value={notes[r.id] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  className="min-w-48 flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={r.status === "approved"}
                  onClick={() => void decide(r.id, "approved")}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={r.status === "rejected"}
                  onClick={() => void decide(r.id, "rejected")}
                >
                  Reject
                </Button>
                {r.status !== "draft" && (
                  <Button size="sm" variant="ghost" onClick={() => void decide(r.id, "draft")}>
                    Back to draft
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
