"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { useState } from "react";
import { ArrowRight, Check, Copy, Pencil, Play, Shuffle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, pnlClass } from "@/lib/utils";
import { postJson, useApi } from "@/lib/use-api";
import { hypothesisNotes, scenarioLabel, SCENARIOS } from "@/lib/backtest-practice";
import { removeDrawings } from "./drawings";
import type { BacktestSessionSummary } from "./types";
import { useMoney } from "@/lib/use-money";

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const TIMES = [
  ["09:00", "Frankfurt"],
  ["14:30", "US-Daten"],
  ["15:00", "Pre-Open"],
  ["15:30", "NY Open"],
  ["16:00", "NY +30"],
  ["20:00", "NY PM"],
] as const;
const MARKETS = [
  { contract: "NQ", symbol: "US100", label: "Nasdaq 100" },
  { contract: "MNQ", symbol: "US100", label: "Nasdaq 100 · Micro" },
  { contract: "ES", symbol: "US500", label: "S&P 500" },
  { contract: "MES", symbol: "US500", label: "S&P 500 · Micro" },
  { contract: "XAU", symbol: "XAUUSD", label: "Gold · Lots" },
] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Backtest landing: pick market + date + time and go; earlier sessions below. */
export function StartScreen({
  sessions,
  traded,
  onOpen,
  onChanged,
}: {
  sessions: BacktestSessionSummary[];
  /** Entries of all backtest trades: those days are already done for that market. */
  traded: { symbol: string; entryAt: number }[];
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const money = useMoney();
  const [market, setMarket] = useState<(typeof MARKETS)[number]>(MARKETS[0]);
  const { data: range } = useApi<{ from: number; to: number }>(
    `/api/replay?symbol=${market.symbol}`,
  );
  const [year, setYear] = useState(2024);
  const [month, setMonth] = useState(2);
  const [day, setDay] = useState(5);
  const [time, setTime] = useState("15:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  // selectable window: 30 days of context behind the start, 2 days of replay ahead
  const minMs = range ? range.from + 30 * 86_400_000 : 0;
  const maxMs = range ? range.to - 2 * 86_400_000 : Infinity;
  const inRange = (y: number, m: number, d: number) => {
    const t = new Date(y, m, d).getTime();
    return t >= minMs - 86_400_000 && t <= maxMs;
  };
  const years = range
    ? Array.from(
        { length: new Date(maxMs).getFullYear() - new Date(minMs).getFullYear() + 1 },
        (_, i) => new Date(minMs).getFullYear() + i,
      )
    : [2022, 2023, 2024, 2025, 2026];
  const done = new Set(
    traded
      .filter((t) => t.symbol === market.symbol)
      .map((t) => {
        const d = new Date(t.entryAt);
        return dayKey(d.getFullYear(), d.getMonth(), d.getDate());
      }),
  );
  const isDone = (d: number) => done.has(dayKey(year, month, d));
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
  const isWeekend = (d: number) => [0, 6].includes(new Date(year, month, d).getDay());
  const dayValid =
    day <= daysInMonth && !isWeekend(day) && !isDone(day) && inRange(year, month, day);

  function pickRandom() {
    if (!range) return;
    let d = new Date(minMs + Math.random() * (maxMs - minMs));
    // skip weekends and days already backtested on this market
    for (let tries = 0; tries < 200; tries++) {
      const taken = done.has(dayKey(d.getFullYear(), d.getMonth(), d.getDate()));
      if (![0, 6].includes(d.getDay()) && !taken) break;
      d = new Date(minMs + Math.random() * (maxMs - minMs));
    }
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setDay(d.getDate());
  }

  async function start() {
    setBusy(true);
    setError("");
    try {
      const { id } = await postJson<{ id: string }>("/api/backtest/sessions", {
        contract: market.contract,
        startAt: new Date(`${dayKey(year, month, day)}T${time}:00`).getTime(),
        scenario,
        notes: hypothesisNotes(hypothesis),
      });
      onOpen(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Session konnte nicht gestartet werden.");
    } finally {
      setBusy(false);
    }
  }

  const selectedLabel = new Date(year, month, Math.min(day, daysInMonth)).toLocaleDateString(
    "de-DE",
    { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  );

  const { ask, dialog } = useConfirm();

  async function rename() {
    if (!renaming) return;
    const name = renaming.name.trim();
    setRenaming(null);
    if (!name) return;
    try {
      await postJson(`/api/backtest/sessions/${renaming.id}`, { name }, "PATCH");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Umbenennen fehlgeschlagen.");
    }
  }
  async function duplicate(s: BacktestSessionSummary) {
    try {
      await postJson("/api/backtest/sessions", {
        contract: s.contract,
        startAt: s.startAt,
        name: `${s.name} (Kopie)`.slice(0, 120),
        timeframe: s.timeframe,
        scenario: s.scenario,
        notes: s.notes,
      });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Duplizieren fehlgeschlagen.");
    }
  }
  return (
    <>
      <div className="mx-auto max-w-5xl space-y-6 p-4">
        <div className="grid gap-4 rounded-lg border bg-card p-4 md:grid-cols-[220px_1fr] md:p-6">
          {/* market + time */}
          <div className="space-y-5">
            <Section title="Markt">
              <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
                {MARKETS.map((m) => (
                  <button
                    key={m.contract}
                    type="button"
                    onClick={() => setMarket(m)}
                    className={cn(
                      "rounded-lg border px-3 py-3 text-left transition-colors",
                      market.contract === m.contract
                        ? "border-[var(--focus)] bg-[var(--selected-bg)]"
                        : "hover:bg-accent",
                    )}
                  >
                    <div className="text-body font-semibold">{m.contract}</div>
                    <div className="text-meta text-muted-foreground">{m.label}</div>
                  </button>
                ))}
              </div>
            </Section>
            <Section title="Uhrzeit">
              <div className="grid grid-cols-2 gap-1.5">
                {TIMES.map(([t, label]) => (
                  <Chip key={t} active={time === t} onClick={() => setTime(t)}>
                    <span className="font-mono">{t}</span>
                    <span className="block text-meta font-normal opacity-70">{label}</span>
                  </Chip>
                ))}
                <input
                  type="time"
                  aria-label="Eigene Uhrzeit"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="h-full min-h-10 rounded-lg border border-input bg-transparent px-2 text-center font-mono text-body [color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>
            </Section>
          </div>

          {/* date */}
          <div className="space-y-4">
            <Section
              title="Datum"
              action={
                <Button variant="ghost" size="sm" onClick={pickRandom} disabled={!range}>
                  <Shuffle /> Zufälliger Tag
                </Button>
              }
            >
              <div className="flex flex-wrap gap-1.5">
                {years.map((y) => (
                  <Chip key={y} active={year === y} onClick={() => setYear(y)} className="px-4">
                    {y}
                  </Chip>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-12">
                {MONTHS.map((name, m) => {
                  const any = Array.from(
                    { length: new Date(year, m + 1, 0).getDate() },
                    (_, i) => i + 1,
                  ).some((d) => inRange(year, m, d));
                  return (
                    <Chip
                      key={name}
                      active={month === m}
                      disabled={!any}
                      onClick={() => setMonth(m)}
                    >
                      {name}
                    </Chip>
                  );
                })}
              </div>
              <div className="mt-3 grid grid-cols-7 gap-1">
                {WEEKDAYS.map((w, i) => (
                  <div
                    key={w}
                    className={cn(
                      "pb-1 text-center text-meta text-muted-foreground",
                      i > 4 && "opacity-50",
                    )}
                  >
                    {w}
                  </div>
                ))}
                {Array.from({ length: lead }, (_, i) => (
                  <div key={`lead${i}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                  const taken = isDone(d);
                  const disabled = taken || isWeekend(d) || !inRange(year, month, d);
                  return (
                    <button
                      key={d}
                      type="button"
                      disabled={disabled}
                      title={taken ? "An diesem Tag hast du schon gebacktestet" : undefined}
                      onClick={() => setDay(d)}
                      className={cn(
                        "relative h-10 rounded-lg text-body tabular-nums transition-colors",
                        day === d && !disabled
                          ? "border-2 border-[var(--focus)] bg-[var(--selected-bg)] font-semibold text-foreground"
                          : "hover:bg-accent disabled:cursor-not-allowed disabled:opacity-25",
                        taken && "bg-muted line-through opacity-40",
                      )}
                    >
                      {d}
                      {taken && (
                        <Check aria-hidden="true" className="absolute right-1 top-0.5 size-3" />
                      )}
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title="Übung (optional)">
              <div className="flex flex-wrap gap-1.5">
                <Chip active={scenario === ""} onClick={() => setScenario("")}>
                  Freies Üben
                </Chip>
                {SCENARIOS.map((sc) => (
                  <Chip key={sc.id} active={scenario === sc.id} onClick={() => setScenario(sc.id)}>
                    {sc.label}
                  </Chip>
                ))}
              </div>
              {SCENARIOS.find((sc) => sc.id === scenario) && (
                <p className="text-meta text-muted-foreground">
                  {SCENARIOS.find((sc) => sc.id === scenario)!.text}
                </p>
              )}
              <input
                value={hypothesis}
                onChange={(e) => setHypothesis(e.target.value)}
                maxLength={160}
                aria-label="Hypothese in einem Satz"
                placeholder="Hypothese in einem Satz: was erwartest du von dieser Session?"
                className="h-9 w-full rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-3 text-body placeholder:text-[var(--text-3)] focus-ring"
              />
            </Section>

            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <div className="mr-auto">
                <div className="text-body font-semibold">
                  {market.contract} · {selectedLabel}
                </div>
                <div className="text-meta text-muted-foreground">
                  ab {time} Uhr · Standard: 10.000 $, Hebel 20×. E-mini-Kontrakte (NQ, ES) passen
                  damit oft nicht – dann MNQ/MES wählen. Änderbar in der Session.
                </div>
              </div>
              {error && <p className="w-full text-meta text-destructive">{error}</p>}
              {isDone(day) && (
                <p className="w-full text-meta text-muted-foreground">
                  Diesen Tag hast du auf {market.label.split(" · ")[0]} (auch als Micro) schon
                  gebacktestet – wähle einen anderen.
                </p>
              )}
              <Button size="lg" onClick={() => void start()} disabled={busy || !dayValid}>
                <Play /> {busy ? "Startet…" : "Backtest starten"}
              </Button>
            </div>
          </div>
        </div>

        {sessions.length > 0 && (
          <Section title="Weitermachen">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="group flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-[var(--border-strong)]"
                >
                  {renaming?.id === s.id ? (
                    <input
                      autoFocus
                      aria-label="Session umbenennen"
                      value={renaming.name}
                      maxLength={120}
                      onChange={(e) => setRenaming({ id: s.id, name: e.target.value })}
                      onBlur={() => void rename()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void rename();
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      className="h-8 min-w-0 flex-1 rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-2 text-body focus-ring"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpen(s.id)}
                      className="min-w-0 flex-1 text-left"
                      title={s.notes || undefined}
                    >
                      <div className="truncate text-body">{s.name}</div>
                      {s.scenario && (
                        <div className="truncate text-meta text-muted-foreground">
                          Szenario: {scenarioLabel(s.scenario)}
                        </div>
                      )}
                      <div className="text-meta text-muted-foreground">
                        {s.trades} Trades ·{" "}
                        <span className={cn("font-mono", pnlClass(s.netPnl))}>
                          {money(s.netPnl)}
                        </span>
                        {s.cursorAt
                          ? ` · bei ${new Date(s.cursorAt).toLocaleDateString("de-DE")}`
                          : ""}
                      </div>
                    </button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={`Session ${s.name} umbenennen`}
                    onClick={() => setRenaming({ id: s.id, name: s.name })}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={`Session ${s.name} duplizieren`}
                    onClick={() => void duplicate(s)}
                  >
                    <Copy />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={`Session ${s.name} löschen`}
                    onClick={async () => {
                      if (
                        !(await ask({
                          title: `Session "${s.name}" mit ${s.trades} Backtest-Trades löschen?`,
                          confirm: "Löschen",
                          cancel: "Abbrechen",
                        }))
                      )
                        return;
                      await postJson(`/api/backtest/sessions/${s.id}`, undefined, "DELETE");
                      removeDrawings(s.id);
                      onChanged();
                    }}
                  >
                    <Trash2 />
                  </Button>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
      {dialog}
    </>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-meta text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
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
      className={cn(
        "rounded-lg border px-2 py-1.5 text-body transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-30",
        active &&
          "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground hover:bg-[var(--selected-bg)]",
        className,
      )}
      {...props}
    />
  );
}
