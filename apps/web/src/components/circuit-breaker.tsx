"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { OctagonAlert, Pencil, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MonetaryValue, MonetaryField } from "@/components/privacy";
import type { BreakerAlert, BreakerLimits } from "@/lib/circuit-breaker";
import { postJson, useApi } from "@/lib/use-api";
import { cn, fmtMoney, pnlClass } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";

interface Status {
  limits: BreakerLimits;
  /** the daily loss that counts today: the day's "Max risk today" or the rulebook value */
  dailyLossToday?: number | null;
  trades: number;
  netPnl: number;
  streak: { kind: "win" | "loss"; count: number } | null;
  alerts: BreakerAlert[];
}

/**
 * Today's hard stops. `panel` shows the counters and lets you set the limits; without it only
 * a tripped breaker is shown, as a banner.
 */
export function CircuitBreaker({ panel = false }: { panel?: boolean }) {
  const redact = useRedact();
  const accounts = useSearchParams().get("accounts");
  const { data, refresh } = useApi<Status>(
    `/api/circuit-breaker${accounts ? `?accounts=${encodeURIComponent(accounts)}` : ""}`,
  );
  const [editing, setEditing] = useState(false);
  if (!data) return null;
  const banner = data.alerts.length > 0 && (
    <div
      role="alert"
      className="rounded-lg border border-loss/50 bg-loss/10 p-3 text-body text-loss-text"
    >
      <div className="flex items-center gap-2 font-semibold">
        <OctagonAlert className="size-4" /> Circuit breaker
      </div>
      <ul className="mt-1 space-y-0.5">
        {data.alerts.map((a) => (
          <li key={a.kind}>
            {redact(a.message)}
            {a.rule && <span className="block text-muted-foreground">Your rule: {a.rule}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
  if (!panel) return banner || null;
  const { limits } = data;
  return (
    <div className="space-y-2">
      {banner}
      <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-card px-4 py-3 text-body">
        <span className="flex items-center gap-2 font-semibold">
          <Zap className="size-4 text-muted-foreground" /> Today
        </span>
        {editing ? (
          <LimitsForm
            limits={limits}
            onDone={() => {
              setEditing(false);
              refresh();
            }}
          />
        ) : (
          <>
            <Counter
              label="Trades"
              value={`${data.trades}${limits.maxTrades ? ` / ${limits.maxTrades}` : ""}`}
            />
            <Counter
              label="Net P&L"
              value={
                <span className={pnlClass(data.netPnl)}>
                  <MonetaryValue>{fmtMoney(data.netPnl)}</MonetaryValue>
                  {(data.dailyLossToday ?? limits.dailyLoss) ? (
                    <span className="text-muted-foreground">
                      {" "}
                      / <MonetaryValue>-${data.dailyLossToday ?? limits.dailyLoss}</MonetaryValue>
                    </span>
                  ) : null}
                </span>
              }
            />
            <Counter
              label="Streak"
              value={
                data.streak ? (
                  <span
                    className={data.streak.kind === "win" ? "text-profit-text" : "text-loss-text"}
                  >
                    {data.streak.count} {data.streak.kind === "win" ? "W" : "L"}
                    <span className="text-muted-foreground"> / {limits.streak}</span>
                  </span>
                ) : (
                  "–"
                )
              }
            />
            <Link
              href="/rules#WB-05"
              className="ml-auto text-meta text-link underline-offset-4 hover:underline"
            >
              Rules
            </Link>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Limits
            </Button>
          </>
        )}
      </section>
    </div>
  );
}

function Counter({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <span>
      <span className="text-meta text-muted-foreground">{label} </span>
      <span className="font-mono tabular-nums">{value}</span>
    </span>
  );
}

function LimitsForm({ limits, onDone }: { limits: BreakerLimits; onDone: () => void }) {
  const [streak, setStreak] = useState(String(limits.streak));
  const [maxTrades, setMaxTrades] = useState(limits.maxTrades?.toString() ?? "");
  const [dailyLoss, setDailyLoss] = useState(limits.dailyLoss?.toString() ?? "");
  const [error, setError] = useState("");
  const num = (s: string) => (s.trim() ? Number(s) : null);
  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    hint: string,
    sensitive = false,
  ) => (
    <label className="flex items-center gap-1.5 text-meta text-muted-foreground">
      {label}
      <MonetaryField sensitive={sensitive}>
        <input
          inputMode="numeric"
          value={value}
          placeholder={hint}
          onChange={(e) => set(e.target.value)}
          className="h-8 w-20 rounded-md border bg-background px-2 font-mono text-body text-foreground"
        />
      </MonetaryField>
    </label>
  );
  return (
    <>
      {field("Stop after streak of", streak, setStreak, "3")}
      {field("Max trades / day", maxTrades, setMaxTrades, "none")}
      {field("Daily loss limit $", dailyLoss, setDailyLoss, "none", true)}
      <Button
        size="sm"
        onClick={async () => {
          try {
            await postJson(
              "/api/circuit-breaker",
              { streak: Number(streak), maxTrades: num(maxTrades), dailyLoss: num(dailyLoss) },
              "PUT",
            );
            onDone();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save.");
          }
        }}
      >
        Save
      </Button>
      {error && <span className={cn("w-full text-meta text-danger-text")}>{error}</span>}
    </>
  );
}
