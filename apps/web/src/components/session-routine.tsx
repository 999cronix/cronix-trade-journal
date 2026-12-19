"use client";

import { useEffect, useState } from "react";
import { CircleCheck, ListChecks, OctagonX, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Chip } from "@/components/inline-trade-review-list";
import { NewsWeekBar } from "@/components/news-week";
import Link from "next/link";
import { postJson, useApi } from "@/lib/use-api";
import {
  STATE_REASONS,
  dayPlanFollowedDefault,
  isPrepared,
  openLoopFacts,
  riskForDay,
} from "@/lib/inline-review";
import { scheduledRules, type Routine as ProgressRule, type RoutineCheck } from "@/lib/progress";
import { useRulebook } from "@/lib/use-rulebook";
import { useUnsavedDraft } from "@/lib/use-unsaved-draft";
import { MARKET_PHASES } from "@/lib/trade-plan";
import { cn } from "@/lib/utils";
import { MonetaryField } from "@/components/privacy";

interface Routine {
  bias: string;
  levels: string;
  maxTrades: number | null;
  phase: string;
  followed: boolean | null;
  emotion: string;
  tomorrow: string;
  stateBefore: string;
  stateReason: string;
  clarity: string;
  scenarios: string;
  maxRisk: number | null;
  planBreak: string;
  notradeWaited: boolean | null;
  notradeNote: string;
}

const STATES = [
  {
    id: "green",
    label: "Clear",
    Icon: CircleCheck,
    icon: "",
  },
  {
    id: "yellow",
    label: "Not sharp",
    Icon: TriangleAlert,
    icon: "text-warn-text",
  },
  {
    id: "red",
    label: "Not fit",
    Icon: OctagonX,
    icon: "text-warn-text",
  },
] as const;
const CLARITIES = [
  { id: "clear", label: "Clear" },
  { id: "mixed", label: "Mixed" },
  { id: "unclear", label: "Unclear: stay flat" },
] as const;

/** WB-21: the five rules the day plan should answer before the session. */
export const SUGGESTED_CHECKLIST = [
  "HTF bias set (daily/4h)",
  "HTF pivots marked (pWH, pWL, pML, pMH, FVGs)",
  "Fib confluence zones drawn (.706/.786)",
  "Liquidity that must be swept noted",
  "Session / kill zone and daily bias set",
];

const BEFORE_STAGE = "Before trading";

/**
 * The daily routine, written by the trader, no AI: state and context, the day plan before the
 * session, and the plan break after it. The weekly review reads it. Unsaved edits are kept in
 * this browser until saved (use-unsaved-draft).
 */
export function SessionRoutine({
  date,
  trades,
}: {
  date: string;
  /** the day's trades once loaded; undefined while loading */
  trades?: { followedPlan?: boolean | null; netPnl?: number }[];
}) {
  const { data } = useApi<{
    routine: Routine;
    today: string;
    suggestion: { date: string; tomorrow: string } | null;
  }>(`/api/journal/${date}/routine`);
  const { data: progress, refresh: refreshProgress } = useApi<{
    rules: ProgressRule[];
    checks: RoutineCheck[];
  }>("/api/workspace/progress");
  const [r, setR] = useState<Routine | null>(null);
  const [status, setStatus] = useState("");
  const [dirty, setDirty] = useState(false);
  const [armed, setArmed] = useState(false);
  const { data: rulebook } = useRulebook();
  const { restore, discard } = useUnsavedDraft(
    `routine:${date}`,
    dirty && r ? (r as unknown as Record<string, unknown>) : {},
    armed,
  );
  useEffect(() => {
    if (!data) return;
    const draft = restore() as Partial<Routine> | null;
    setR(draft ? { ...data.routine, ...draft } : data.routine);
    if (draft) {
      setDirty(true);
      setStatus("Restored unsaved changes");
    }
    setArmed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  if (!r) return null;
  const written = (rulebook?.rulebook.contingencies ?? []).filter((c) => c.rule.trim());
  const set = (change: Partial<Routine>) => {
    setR({ ...r, ...change });
    setDirty(true);
    setStatus("");
  };
  const followed = r.followed ?? (trades ? dayPlanFollowedDefault(trades) : null);
  const prepared = isPrepared(r);
  const noTradeDay = prepared && trades !== undefined && trades.length === 0;
  const loops = trades ? openLoopFacts(trades, prepared) : null;
  const isToday = data?.today === date;
  const guidance = rulebook ? riskForDay(rulebook.rulebook, r.stateBefore, r.clarity) : null;
  const before = scheduledRules(
    (progress?.rules ?? []).filter((x) => x.stage === BEFORE_STAGE),
    date,
  );
  const missingSuggested = SUGGESTED_CHECKLIST.filter(
    (title) => !(progress?.rules ?? []).some((x) => x.title === title && !x.archivedAt),
  );
  async function save() {
    try {
      await postJson(`/api/journal/${date}/routine`, { ...r, followed }, "PUT");
      discard();
      setDirty(false);
      setStatus("Saved");
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "Could not save.");
    }
  }
  async function addChecklist() {
    try {
      for (const title of missingSuggested)
        await postJson("/api/workspace/progress", {
          title,
          stage: BEFORE_STAGE,
          weekdays: [1, 2, 3, 4, 5],
        });
      refreshProgress();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "Could not add the checklist.");
    }
  }
  async function tick(ruleId: string, done: boolean) {
    try {
      await postJson("/api/workspace/progress", { ruleId, date, done });
      refreshProgress();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "Could not save the tick.");
    }
  }
  const reasons =
    r.stateBefore === "yellow" || r.stateBefore === "red" ? STATE_REASONS[r.stateBefore] : [];
  return (
    <Card className="h-fit">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4" /> Session routine
          {prepared && (
            <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-meta font-normal text-foreground">
              <CircleCheck aria-hidden="true" className="size-3" /> Prepared
            </span>
          )}
        </CardTitle>
        <span className="flex items-center gap-2 text-meta text-muted-foreground">
          <span role="status">{status}</span>
          <Button size="sm" onClick={() => void save()}>
            Save
          </Button>
        </span>
      </CardHeader>
      <CardContent className="space-y-4 text-body">
        <NewsWeekBar />
        <section className="space-y-2">
          <h3 className="text-meta text-muted-foreground">Before the session</h3>
          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-28 text-meta">State before session</span>
              {STATES.map(({ id, label, Icon, icon }) => (
                <Chip
                  key={id}
                  active={r.stateBefore === id}
                  onClick={() =>
                    set({ stateBefore: r.stateBefore === id ? "" : id, stateReason: "" })
                  }
                >
                  <Icon aria-hidden="true" className={cn("size-3.5", icon)} />
                  {label}
                </Chip>
              ))}
              {reasons.length > 0 && (
                <>
                  <span className="ml-2 text-meta text-muted-foreground">Reason</span>
                  {reasons.map((reason) => (
                    <Chip
                      key={reason}
                      active={r.stateReason === reason}
                      onClick={() => set({ stateReason: r.stateReason === reason ? "" : reason })}
                    >
                      {reason}
                    </Chip>
                  ))}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-28 text-meta">Context today</span>
              {CLARITIES.map(({ id, label }) => (
                <Chip
                  key={id}
                  active={r.clarity === id}
                  onClick={() => set({ clarity: r.clarity === id ? "" : id })}
                >
                  {label}
                </Chip>
              ))}
            </div>
            {guidance && r.clarity && (
              <p
                className={cn(
                  "text-meta",
                  guidance.kind === "flat" ? "text-warn-text" : "text-muted-foreground",
                )}
              >
                {guidance.kind === "flat"
                  ? "No trades today: context unclear."
                  : `Risk today: ${guidance.pct}% per trade (${guidance.kind === "reduced" ? "reduced, context mixed" : "standard"}).`}{" "}
                {guidance.hint}
              </p>
            )}
            {isToday && (!r.stateBefore || !r.clarity) && (
              <p className="text-meta text-muted-foreground">
                Both are needed before a plan can be executed today.
              </p>
            )}
          </div>
          {written.length > 0 && (
            <div className="rounded-lg border p-3">
              <div className="mb-1 flex items-center justify-between text-meta text-muted-foreground">
                If-then rules
                <Link href="/rules#WB-06" className="text-link underline-offset-4 hover:underline">
                  Rules
                </Link>
              </div>
              <ul className="space-y-1 text-body">
                {written.map((c) => (
                  <li key={c.prompt}>
                    <span className="text-muted-foreground">{c.prompt} </span>
                    {c.rule}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data?.suggestion && !r.bias.trim() && (
            <p className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-meta text-muted-foreground">
              <span className="min-w-0">
                Your Tomorrow from {data.suggestion.date}: {data.suggestion.tomorrow}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => set({ bias: data.suggestion!.tomorrow })}
              >
                Use as bias
              </Button>
            </p>
          )}
          <Input
            value={r.bias}
            onChange={(e) => set({ bias: e.target.value })}
            placeholder="Bias and why (Daily → 4H → 1H)"
          />
          <Textarea
            rows={2}
            value={r.levels}
            onChange={(e) => set({ levels: e.target.value })}
            placeholder="PWH/PWL, PDH/PDL, naked POCs …"
          />
          <Textarea
            rows={2}
            value={r.scenarios}
            onChange={(e) => set({ scenarios: e.target.value })}
            placeholder="Scenarios (if X then Y)"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-meta text-muted-foreground">Max trades</span>
            <Input
              type="number"
              min={0}
              max={50}
              value={r.maxTrades ?? ""}
              onChange={(e) =>
                set({ maxTrades: e.target.value === "" ? null : Number(e.target.value) })
              }
              className="h-8 w-16"
            />
            <span className="ml-2 text-meta text-muted-foreground">Max risk today</span>
            <MonetaryField>
              <Input
                type="number"
                min={0}
                value={r.maxRisk ?? ""}
                placeholder={rulebook?.rulebook.dailyLoss?.toString() ?? "none"}
                onChange={(e) =>
                  set({ maxRisk: e.target.value === "" ? null : Number(e.target.value) })
                }
                className="h-8 w-24"
              />
            </MonetaryField>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-meta text-muted-foreground">Market</span>
            {MARKET_PHASES.map((p) => (
              <Chip
                key={p}
                active={r.phase === p}
                onClick={() => set({ phase: r.phase === p ? "" : p })}
              >
                {p}
              </Chip>
            ))}
          </div>
          <div className="space-y-1.5 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
              Checklist before trading
              {missingSuggested.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void addChecklist()}
                >
                  <Plus /> Add suggested checklist
                </Button>
              )}
            </div>
            {before.length === 0 ? (
              <p className="text-meta text-muted-foreground">No routine is scheduled today.</p>
            ) : (
              <ul className="space-y-1">
                {before.map((rule) => {
                  const done = (progress?.checks ?? []).some(
                    (c) => c.ruleId === rule.id && c.date === date && c.done,
                  );
                  return (
                    <li key={rule.id}>
                      <label className="flex items-center gap-2 text-body">
                        <Checkbox
                          checked={done}
                          onCheckedChange={(v) => void tick(rule.id, v === true)}
                        />
                        {rule.title}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="text-meta text-muted-foreground">After the session</h3>
          {noTradeDay ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-meta">1. Did I wait for my setup?</span>
                {([true, false] as const).map((v) => (
                  <Chip
                    key={String(v)}
                    active={r.notradeWaited === v}
                    onClick={() => set({ notradeWaited: r.notradeWaited === v ? null : v })}
                  >
                    {v ? "Yes" : "No"}
                  </Chip>
                ))}
              </div>
              <Textarea
                rows={2}
                value={r.notradeNote}
                onChange={(e) => set({ notradeNote: e.target.value })}
                placeholder="What did I do instead of forcing a trade?"
              />
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-meta">1. Plan followed today?</span>
                {([true, false] as const).map((v) => (
                  <Chip
                    key={String(v)}
                    active={followed === v}
                    onClick={() => set({ followed: followed === v ? null : v })}
                  >
                    {v ? "Yes" : "No"}
                  </Chip>
                ))}
              </div>
              {followed === false && (
                <div>
                  <Textarea
                    rows={2}
                    maxLength={300}
                    value={r.planBreak}
                    onChange={(e) => set({ planBreak: e.target.value })}
                    placeholder="Where did the plan break, and why?"
                  />
                  <div className="text-right text-meta text-muted-foreground tnum">
                    {r.planBreak.length} / 300
                  </div>
                </div>
              )}
            </>
          )}
          <Textarea
            rows={2}
            value={r.tomorrow}
            onChange={(e) => set({ tomorrow: e.target.value })}
            placeholder="Tomorrow: What is price testing now? What sits above/below? What does a rejection keep intact? What must happen to call it a change, not a range?"
          />
          {loops && (
            <div className="space-y-1" aria-label="Open loops today">
              <h3 className="text-meta text-muted-foreground">Open loops today</h3>
              <ul className="space-y-1 text-meta">
                <li>
                  Loss: accept it, log it, then ask why until you reach something you control.{" "}
                  <span className={cn("font-mono tnum", loops.losses > 0 && "text-warn-text")}>
                    Losses today: {loops.losses}
                  </span>
                </li>
                <li>
                  Mistake: tag it in the journal and look at it in the review.{" "}
                  <span className={cn("font-mono tnum", loops.mistakes > 0 && "text-warn-text")}>
                    Plan broken today: {loops.mistakes}
                  </span>
                </li>
                <li>
                  Uncertainty: build the day plan before the session, with no question marks.{" "}
                  <span className={cn("font-mono tnum", !loops.prepared && "text-warn-text")}>
                    Day plan ready: {loops.prepared ? "yes" : "no"}
                  </span>
                </li>
                <li>
                  Missed setup: write it down as a missed trade with the reason, then let it go.
                </li>
              </ul>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
