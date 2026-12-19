"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fmtPct,
  openRiskSummary,
  raiseHint,
  riskCheck,
  type RiskCheck,
  type Rulebook,
  type RulebookStatus,
} from "@/lib/rulebook";
import { useRulebook } from "@/lib/use-rulebook";
import { weekRiskInput } from "@/lib/week-plan";
import { useWeekPlan } from "./week-type";
import { cn } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";

interface CheckInput {
  symbol: string;
  direction: "long" | "short";
  /** Dollar risk of the plan; null while it cannot be computed. */
  riskUsd: number | null;
  accountId: string | null;
  /** The plan itself is left out of the "other open plans" list. */
  planId?: string;
  override: string;
}

/** The rulebook checks of one plan: risk cap (WB-01), open risk and correlation (WB-04). */
export function useRiskCheck({
  symbol,
  direction,
  riskUsd,
  accountId,
  planId,
  override,
}: CheckInput) {
  const { data } = useRulebook(accountId);
  const { data: weekData } = useWeekPlan();
  const week = weekData ? weekRiskInput(weekData.plan.types, weekData.plan.riskPct) : null;
  return useMemo(() => {
    if (!data) return null;
    const { rulebook: rb, status } = data;
    const riskPct = riskUsd !== null && status.equity ? (riskUsd / status.equity) * 100 : null;
    const check: RiskCheck = riskCheck(rb, {
      riskPct,
      override,
      eventDay: status.eventDay,
      week,
    });
    const candidate = symbol.trim() ? { symbol, direction, riskUsd } : undefined;
    const summary = openRiskSummary(rb, status.positions, status.equity, candidate);
    const others = status.readyPlans.filter((p) => p.id !== planId);
    const sameBet = openRiskSummary(
      rb,
      [...status.positions, ...others],
      status.equity,
      candidate,
    ).sameBet;
    return {
      rb: rb as Rulebook,
      status: status as RulebookStatus,
      riskPct,
      check,
      summary,
      sameBet,
      raise: raiseHint(rb, riskPct),
      noBalance: riskUsd !== null && status.equity === null,
    };
  }, [data, week?.label, week?.riskPct, symbol, direction, riskUsd, planId, override]);
}

/**
 * Under the risk field and on the plan sheet: does the plan fit the rulebook? Warnings link to
 * /rules; only the risk cap can lock Execute, and a written override reason lifts that lock.
 */
export function RuleChecks({
  className,
  onOverride,
  onSplit,
  ...input
}: CheckInput & {
  className?: string;
  /** Called when the override reason is committed (on blur). */
  onOverride?: (text: string) => void;
  /** Called with the dollar risk for a 50/50 split with an open correlated position. */
  onSplit?: (riskUsd: number) => void;
}) {
  const redact = useRedact();
  const r = useRiskCheck(input);
  const [text, setText] = useState(input.override);
  if (!r) return null;
  const { check, summary, status, rb } = r;
  const split =
    r.sameBet && onSplit && status.equity ? (status.equity * r.sameBet.suggestPct) / 100 : null;

  return (
    <div className={cn("space-y-1.5 text-meta", className)}>
      {check.level !== "ok" && (
        <p
          role={check.level === "over" ? "alert" : "status"}
          className={check.level === "over" ? "text-danger-text" : "text-warn-text"}
        >
          {redact(check.message)}.{" "}
          {check.level === "over" &&
            (check.blocked
              ? "Execute is locked until the size drops or you write a reason."
              : check.overridden
                ? "Override reason is written."
                : "Mode is Warn: Execute stays open.")}{" "}
          <Link href="/rules#WB-01" className="text-link underline-offset-4 hover:underline">
            Rules
          </Link>
        </p>
      )}
      {check.level === "over" && onOverride && (
        <label className="grid gap-1 text-muted-foreground">
          Override reason (lifts the lock)
          <Input
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text !== input.override && onOverride(text.trim())}
            placeholder="Why this plan may risk more than the cap"
          />
        </label>
      )}
      {r.noBalance && (
        <p className="text-muted-foreground">
          Set a start balance on the account to check the risk in %.
        </p>
      )}
      {r.raise && <p className="text-muted-foreground">{r.raise}</p>}
      <p className="text-muted-foreground">
        <span className="font-mono tabular-nums">
          Open risk now: {summary.totalPct === null ? "–" : fmtPct(summary.totalPct)}
        </span>
        {summary.count > 0 && ` · ${summary.count} open`}
        {summary.unknown > 0 && ` · ${summary.unknown} risk unknown`}
        {summary.groups.length > 0 &&
          ` · ${summary.groups.map((g) => `${g.name} ${g.direction} ${fmtPct(g.riskPct)}`).join(", ")}`}
      </p>
      {summary.warnings.map((w) => (
        <p key={w} role="status" className="text-warn-text">
          {w}{" "}
          <Link href="/rules#WB-04" className="text-link underline-offset-4 hover:underline">
            Rules
          </Link>
        </p>
      ))}
      {r.sameBet && (
        <div className="space-y-1.5">
          <p role="status" className="text-warn-text">
            This is one bet. Size it as one.
            {r.sameBet.groupRiskPct !== null &&
              ` ${r.sameBet.groupName} ${r.sameBet.direction} would be ${fmtPct(r.sameBet.groupRiskPct)}.`}
          </p>
          {status.rules.correlated && (
            <p className="text-muted-foreground">Your rule: {status.rules.correlated}</p>
          )}
          {split !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSplit?.(Math.round(split))}
            >
              Split risk 50/50 with open correlated position (WB-04 / 031 p. 5)
            </Button>
          )}
        </div>
      )}
      {rb.learning && check.level === "ok" && (
        <p className="text-muted-foreground">Learning phase: cap {fmtPct(check.capPct)}.</p>
      )}
    </div>
  );
}
