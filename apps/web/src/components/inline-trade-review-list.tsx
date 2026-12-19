"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, TriangleAlert, X } from "lucide-react";
import { Pnl } from "@/components/pnl";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isTypingTarget } from "@/lib/backtest-keys";
import {
  ENTRY_TYPES,
  ENTRY_TYPE_LABEL,
  MISTAKE_TAGS,
  PROCESS_NOTES,
  QUADRANT_TEXT,
  computePlanVsActualLeak,
  quadrantOf,
  summarizeDayReview,
  type EntryType,
  type PlanLevelsLite,
  type Quadrant,
} from "@/lib/inline-review";
import { postJson, useApi } from "@/lib/use-api";
import { EMOTIONS } from "@/lib/trade-plan";
import { tradePath } from "@/lib/trade-links";
import { cn, fmtNumber } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";

/** The columns of a trade row this review reads and writes. */
export interface ReviewTrade {
  key: string;
  symbol: string;
  direction: string;
  status: string;
  netPnl: number;
  quantity: number;
  avgEntry: number;
  avgExit: number | null;
  stopLoss?: number | null;
  followedPlan?: boolean | null;
  emotion?: string | null;
  mistakesJson?: string | null;
  entryType?: string | null;
  planAdherenceScore?: number | null;
  inlineReviewedAt?: string | null;
}

export interface PlanForReview extends PlanLevelsLite {
  tradeKey: string | null;
}

const mistakesOf = (trade: ReviewTrade): string[] => {
  try {
    const parsed = JSON.parse(trade.mistakesJson ?? "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};

export const Chip = ({
  active,
  onClick,
  disabled,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={active}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      "inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-1 text-meta transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60",
      active && "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground",
      className,
    )}
  >
    {children}
  </button>
);

const TONE_CLASS = {
  neutral: "border-border bg-secondary text-foreground",
  warn: "border-warn-border bg-warn-bg text-warn-text",
} as const;

/** The verdict for process x result. Colour never stands alone: icon and words come with it. */
export function QuadrantBadge({ quadrant }: { quadrant: Quadrant }) {
  const q = QUADRANT_TEXT[quadrant];
  const Icon = quadrant === "broke_won" ? TriangleAlert : quadrant === "broke_lost" ? X : Check;
  return (
    <p
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-md border px-2 py-1.5 text-meta",
        TONE_CLASS[q.tone],
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>{q.sentence}</span>
    </p>
  );
}

/** Plan against what was taken (B-123); renders nothing when the trade has no plan. */
export function LeakCheck({
  plan,
  trade,
}: {
  plan: PlanLevelsLite | undefined;
  trade: Pick<ReviewTrade, "avgEntry" | "stopLoss" | "quantity">;
}) {
  const redact = useRedact();
  if (!plan) return null;
  const { leaks, hasLeak } = computePlanVsActualLeak(plan, {
    avgEntry: trade.avgEntry,
    stopLoss: trade.stopLoss ?? null,
    quantity: trade.quantity,
  });
  return (
    <div className="space-y-0.5 text-meta">
      <div className="text-muted-foreground">
        Planned: entry {plan.entry ?? "–"} · stop {plan.stop ?? "–"} · size {plan.size ?? "–"}
        {" | "}Actual: {fmtNumber(trade.avgEntry)} · stop {trade.stopLoss ?? "–"} ·{" "}
        {fmtNumber(trade.quantity, 4)}
      </div>
      {hasLeak ? (
        <ul className="space-y-0.5 text-warn-text">
          {leaks.map((l) => (
            <li key={l.kind} className="flex items-center gap-1">
              <TriangleAlert aria-hidden="true" className="size-3 shrink-0" />
              Leak: {redact(l.message)}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-1 text-muted-foreground">
          <Check aria-hidden="true" className="size-3" /> No leak: entry, stop and size match the
          plan
        </div>
      )}
    </div>
  );
}

/** Mistake tags; locked to "None" while the plan was followed (B-125). */
export function MistakeChips({
  followed,
  mistakes,
  onChange,
}: {
  followed: boolean | null | undefined;
  mistakes: string[];
  onChange: (next: string[]) => void;
}) {
  if (followed === true)
    return (
      <p className="inline-flex items-center gap-1 text-meta text-foreground">
        <Check aria-hidden="true" className="size-3.5" />
        None: clean execution, no tag even if it lost
      </p>
    );
  const toggle = (tag: string) =>
    onChange(mistakes.includes(tag) ? mistakes.filter((m) => m !== tag) : [...mistakes, tag]);
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Mistake tags">
      {MISTAKE_TAGS.map((tag) => (
        <Chip key={tag} active={mistakes.includes(tag)} onClick={() => toggle(tag)}>
          {tag}
        </Chip>
      ))}
    </div>
  );
}

export function EntryTypeChips({
  value,
  onChange,
}: {
  value: string | null | undefined;
  onChange: (next: EntryType | null) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Entry type">
      {ENTRY_TYPES.map((t) => (
        <Chip key={t} active={value === t} onClick={() => onChange(value === t ? null : t)}>
          {ENTRY_TYPE_LABEL[t]}
        </Chip>
      ))}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span className="w-16 shrink-0 text-meta text-muted-foreground">{label}</span>
    {children}
  </div>
);

/**
 * Every trade of the day, reviewed where it is listed: process, result, state, mistake, entry
 * type and a process note, without leaving the day (WB-21/22/23, B-123..128). `j`/`k` move
 * between trades and `1`..`4` set the process note of the active one.
 */
export function InlineTradeReviewList({
  date,
  trades,
  query,
  onChanged,
}: {
  date: string;
  trades: ReviewTrade[];
  query: string;
  onChanged: () => void;
}) {
  const { data: planData } = useApi<{ plans: PlanForReview[] }>("/api/plans");
  const { data: missedData } = useApi<{
    trades: {
      id: string;
      symbol: string;
      direction: string;
      observedAt: string;
      archivedAt: string | null;
    }[];
  }>("/api/workspace/missed");
  const plansByTrade = useMemo(
    () => new Map((planData?.plans ?? []).filter((p) => p.tradeKey).map((p) => [p.tradeKey!, p])),
    [planData],
  );
  const missed = (missedData?.trades ?? []).filter(
    (m) => !m.archivedAt && m.observedAt.slice(0, 10) === date,
  );
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  const current = trades[Math.min(active, trades.length - 1)];

  const patch = async (key: string, body: Record<string, unknown>) => {
    try {
      setError("");
      await postJson(`/api/trades/${encodeURIComponent(key)}`, body, "PATCH");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || !trades.length) return;
      if (isTypingTarget(event.target instanceof Element ? event.target : null)) return;
      if (event.key === "j") setActive((i) => Math.min(i + 1, trades.length - 1));
      else if (event.key === "k") setActive((i) => Math.max(i - 1, 0));
      else if (/^[1-4]$/.test(event.key) && current)
        void patch(current.key, {
          planAdherenceScore: Number(event.key),
          inlineReviewed: true,
        });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, current?.key]);

  const summary = summarizeDayReview(
    trades.map((t) => ({
      followedPlan: t.followedPlan ?? null,
      status: t.status,
      score: t.planAdherenceScore ?? null,
      entryType: t.entryType ?? null,
      reviewed: !!t.inlineReviewedAt,
    })),
  );
  if (!trades.length && !missed.length) return null;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Review the day</CardTitle>
        <span className="text-meta text-muted-foreground">
          {summary.reviewed} of {summary.total} reviewed
          {summary.adherenceAvg !== null && ` · process ${summary.adherenceAvg.toFixed(1)} of 4`}
          {summary.badProcessWins > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 text-warn-text">
              <TriangleAlert aria-hidden="true" className="size-3" />
              Broke the plan and won: {summary.badProcessWins}
            </span>
          )}
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        {trades.length > 0 && (
          <p className="text-meta text-muted-foreground">
            <kbd className="rounded border px-1">j</kbd>{" "}
            <kbd className="rounded border px-1">k</kbd> move between trades ·{" "}
            <kbd className="rounded border px-1">1</kbd> to{" "}
            <kbd className="rounded border px-1">4</kbd> set the process note
          </p>
        )}
        {error && (
          <p role="alert" className="text-meta text-danger-text">
            {error}
          </p>
        )}
        {trades.map((trade, index) => {
          const quadrant = quadrantOf(trade.followedPlan ?? null, trade.status);
          const mistakes = mistakesOf(trade);
          const isActive = trade.key === current?.key;
          return (
            <section
              key={trade.key}
              aria-label={`${trade.symbol} ${trade.direction} review`}
              onClick={() => setActive(index)}
              className={cn("space-y-2 rounded-lg border p-3", isActive && "border-[var(--focus)]")}
            >
              <div className="flex flex-wrap items-center gap-2 text-body">
                <Badge
                  variant={
                    trade.status === "win"
                      ? "profit"
                      : trade.status === "loss"
                        ? "loss"
                        : "secondary"
                  }
                >
                  {trade.status.toUpperCase()}
                </Badge>
                <span>{trade.symbol}</span>
                <span className="text-meta text-muted-foreground">{trade.direction}</span>
                <Pnl value={trade.netPnl} className="ml-auto" />
                <Link
                  href={`${tradePath(trade.key)}${query ? `?${query}` : ""}`}
                  className="inline-flex items-center gap-1 text-meta text-link underline-offset-4 hover:underline"
                >
                  Open trade
                  <ExternalLink aria-hidden="true" className="size-3" />
                </Link>
              </div>
              <Row label="Process">
                {([true, false] as const).map((v) => (
                  <Chip
                    key={String(v)}
                    active={trade.followedPlan === v}
                    onClick={() =>
                      void patch(trade.key, {
                        followedPlan: trade.followedPlan === v ? null : v,
                        inlineReviewed: true,
                      })
                    }
                  >
                    {v ? "Followed the plan" : "Broke the plan"}
                  </Chip>
                ))}
                {PROCESS_NOTES.map((n) => (
                  <Chip
                    key={n.score}
                    active={trade.planAdherenceScore === n.score}
                    onClick={() =>
                      void patch(trade.key, {
                        planAdherenceScore: trade.planAdherenceScore === n.score ? null : n.score,
                        inlineReviewed: true,
                      })
                    }
                  >
                    <span className="tnum">{n.score}</span> {n.label}
                  </Chip>
                ))}
              </Row>
              {quadrant && <QuadrantBadge quadrant={quadrant} />}
              <Row label="Mistake">
                <MistakeChips
                  followed={trade.followedPlan}
                  mistakes={mistakes}
                  onChange={(next) =>
                    void patch(trade.key, { mistakes: next, inlineReviewed: true })
                  }
                />
              </Row>
              <details open={!!trade.emotion || !!trade.entryType} className="space-y-2">
                <summary className="cursor-pointer text-meta text-muted-foreground">More</summary>
                <div className="mt-2 space-y-2">
                  <Row label="State">
                    {EMOTIONS.map((e) => (
                      <Chip
                        key={e}
                        active={trade.emotion === e}
                        onClick={() =>
                          void patch(trade.key, {
                            emotion: trade.emotion === e ? null : e,
                            inlineReviewed: true,
                          })
                        }
                      >
                        {e}
                      </Chip>
                    ))}
                  </Row>
                  <Row label="Entry">
                    <EntryTypeChips
                      value={trade.entryType}
                      onChange={(next) =>
                        void patch(trade.key, { entryType: next, inlineReviewed: true })
                      }
                    />
                  </Row>
                </div>
              </details>
              <LeakCheck plan={plansByTrade.get(trade.key)} trade={trade} />
            </section>
          );
        })}
        {missed.length > 0 && (
          <div className="rounded-lg border border-dashed p-3 text-body">
            <div className="mb-1 text-meta text-muted-foreground">Missed setups this day</div>
            <ul className="space-y-0.5">
              {missed.map((m) => (
                <li key={m.id}>
                  {m.symbol} <span className="text-meta text-muted-foreground">{m.direction}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
