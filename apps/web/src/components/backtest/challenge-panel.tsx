"use client";

import { useMemo, useState } from "react";
import { Dices, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { monteCarlo, runChallenge, type Challenge } from "@/lib/prop-challenge";
import { cn } from "@/lib/utils";
import { postJson } from "@/lib/use-api";
import type { BacktestSession, BacktestTrade } from "./types";
import { useMoney } from "@/lib/use-money";

/** Common evaluation sizes as a starting point; check your firm's current rules. */
const EXAMPLES: { label: string; c: Challenge }[] = [
  { label: "50K", c: { target: 3000, maxDrawdown: 2000, trailing: true, dailyLoss: 1000 } },
  { label: "100K", c: { target: 6000, maxDrawdown: 3000, trailing: true, dailyLoss: 2000 } },
  { label: "150K", c: { target: 9000, maxDrawdown: 4500, trailing: true, dailyLoss: 3000 } },
];
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);

/** Strategy report → Prop-Challenge: the session's trades run against evaluation rules. */
export function ChallengePanel({
  session,
  trades,
  onSaved,
}: {
  session: BacktestSession;
  trades: BacktestTrade[];
  onSaved: () => void;
}) {
  const money = useMoney();
  const saved: Challenge | null = session.challengeJson ? JSON.parse(session.challengeJson) : null;
  const [draft, setDraft] = useState<Record<keyof Challenge, string | boolean>>(() => ({
    target: String(saved?.target ?? ""),
    maxDrawdown: String(saved?.maxDrawdown ?? ""),
    trailing: saved?.trailing ?? true,
    dailyLoss: String(saved?.dailyLoss ?? ""),
  }));
  const [error, setError] = useState("");
  const [horizon, setHorizon] = useState(String(Math.max(50, trades.length)));
  const [sim, setSim] = useState<ReturnType<typeof monteCarlo> | null>(null);

  const ordered = useMemo(() => [...trades].sort((a, b) => a.exitAt - b.exitAt), [trades]);
  const state = saved
    ? runChallenge(
        ordered.map((t) => ({ pnl: t.pnl, day: dayOf(t.exitAt) })),
        session.startBalance,
        saved,
      )
    : null;

  async function save(c: Challenge | null) {
    try {
      await postJson(`/api/backtest/sessions/${session.id}`, { challenge: c }, "PATCH");
      setError("");
      setSim(null);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Speichern fehlgeschlagen.");
    }
  }
  const fromDraft = (): Challenge => ({
    target: Number(draft.target),
    maxDrawdown: Number(draft.maxDrawdown),
    trailing: draft.trailing as boolean,
    dailyLoss: String(draft.dailyLoss).trim() ? Number(draft.dailyLoss) : null,
  });
  const input = (key: "target" | "maxDrawdown" | "dailyLoss", label: string) => (
    <label className="grid gap-1 text-meta text-muted-foreground">
      {label}
      <input
        inputMode="decimal"
        value={String(draft[key])}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className="h-8 w-28 rounded-md border bg-background px-2 font-mono text-body text-foreground"
      />
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {input("target", "Gewinnziel $")}
        {input("maxDrawdown", "Max. Drawdown $")}
        {input("dailyLoss", "Tagesverlust $ (optional)")}
        <label className="flex h-8 items-center gap-2 text-meta">
          <input
            type="checkbox"
            className="size-4 accent-[var(--brand)]"
            checked={draft.trailing as boolean}
            onChange={(e) => setDraft({ ...draft, trailing: e.target.checked })}
          />
          Trailing Drawdown
        </label>
        <Button size="sm" onClick={() => void save(fromDraft())}>
          Regeln speichern
        </Button>
        {saved && (
          <Button size="sm" variant="ghost" onClick={() => void save(null)}>
            Entfernen
          </Button>
        )}
        <span className="flex items-center gap-1 text-meta text-muted-foreground">
          Beispiele:
          {EXAMPLES.map((e) => (
            <button
              key={e.label}
              type="button"
              onClick={() =>
                setDraft({
                  target: String(e.c.target),
                  maxDrawdown: String(e.c.maxDrawdown),
                  trailing: e.c.trailing,
                  dailyLoss: String(e.c.dailyLoss ?? ""),
                })
              }
              className="min-h-6 min-w-6 rounded border px-2 hover:bg-accent"
            >
              {e.label}
            </button>
          ))}
        </span>
      </div>
      {error && <p className="text-meta text-destructive">{error}</p>}
      <p className="text-meta text-muted-foreground">
        Die Beispiele sind typische Größen, keine Regeln einer bestimmten Firma. Prüfe die aktuellen
        Regeln deiner Prop-Firma.
      </p>

      {state && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border p-3 text-body",
            state.status === "passed" && "border-profit/50 bg-profit/10",
            state.status === "failed" && "border-loss/50 bg-loss/10",
          )}
        >
          <span className="flex items-center gap-2 font-semibold">
            <Trophy className="size-4" />
            {state.status === "passed"
              ? "Bestanden"
              : state.status === "failed"
                ? "Nicht bestanden"
                : "Läuft"}
          </span>
          <span>
            {state.reason}
            {state.after ? ` (nach ${state.after} Trades)` : ""}
          </span>
          <span className="text-muted-foreground">
            Drawdown genutzt <b className="font-mono text-foreground">{pct(state.drawdownUsed)}</b>
          </span>
          <span className="text-muted-foreground">
            Schlechtester Tag <b className="font-mono text-foreground">{money(state.worstDay)}</b>
          </span>
        </div>
      )}

      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-end gap-3">
          <span className="flex items-center gap-2 text-body font-semibold">
            <Dices className="size-4 text-muted-foreground" /> Monte Carlo
          </span>
          <label className="grid gap-1 text-meta text-muted-foreground">
            Trades pro Durchlauf
            <input
              inputMode="numeric"
              value={horizon}
              onChange={(e) => setHorizon(e.target.value)}
              className="h-8 w-24 rounded-md border bg-background px-2 font-mono text-body text-foreground"
            />
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={trades.length < 10}
            onClick={() =>
              setSim(
                monteCarlo(
                  trades.map((t) => t.pnl),
                  {
                    start: session.startBalance,
                    horizon: Math.max(1, Math.min(1000, Number(horizon) || 50)),
                    challenge: saved ?? undefined,
                  },
                ),
              )
            }
          >
            2.000 Durchläufe simulieren
          </Button>
          {trades.length < 10 && (
            <span className="text-meta text-muted-foreground">
              Ab 10 Backtest-Trades (jetzt {trades.length}).
            </span>
          )}
        </div>
        {sim && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Median P&L" value={money(sim.p50)} />
            <Stat label="Schlechteste 5 %" value={money(sim.p5)} />
            <Stat label="Beste 5 %" value={money(sim.p95)} />
            <Stat label="Verlust-Wahrscheinlichkeit" value={pct(sim.lossProb)} />
            <Stat label="Drawdown Median" value={money(-sim.ddP50)} />
            <Stat label="Drawdown 95 %" value={money(-sim.ddP95)} />
            {sim.passProb !== null && (
              <>
                <Stat label="Challenge bestanden" value={pct(sim.passProb)} good />
                <Stat label="Drawdown gerissen" value={pct(sim.failProb)} bad />
              </>
            )}
          </div>
        )}
        <p className="text-meta text-muted-foreground">
          Zieht deine Backtest-Ergebnisse zufällig neu (mit Zurücklegen). Das zeigt die Streuung,
          die allein aus der Reihenfolge entsteht. Es setzt voraus, dass deine Trades repräsentativ
          sind; bei wenigen Trades ist das Ergebnis unsicher.
        </p>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  good,
  bad,
}: {
  label: string;
  value: string;
  good?: boolean;
  bad?: boolean;
}) {
  return (
    <div className="rounded-lg bg-muted px-3 py-1.5">
      <div className="text-meta text-muted-foreground">{label}</div>
      <div
        className={cn(
          "font-mono text-body font-semibold tabular-nums",
          good && "text-profit",
          bad && "text-loss-text",
        )}
      >
        {value}
      </div>
    </div>
  );
}
