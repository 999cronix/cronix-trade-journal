"use client";

import { Check, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { splitTargets } from "@/lib/backtest";
import { cn } from "@/lib/utils";
import { usePrivacy } from "@/components/privacy";

export interface LadderRow {
  price: string;
  pct: string;
  /** Fill price once the target was hit. */
  filled?: number | null;
}

/** One click to a common split; the count of targets follows the preset. */
export const LADDER_PRESETS: { label: string; pcts: number[] }[] = [
  { label: "100", pcts: [100] },
  { label: "50/50", pcts: [50, 50] },
  { label: "50/25/25", pcts: [50, 25, 25] },
  { label: "3 × ⅓", pcts: [34, 33, 33] },
];

// TP1 is the strongest green, later targets fade: the same order as on the chart
const SHADE = ["bg-profit", "bg-profit/65", "bg-profit/40"];

const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/**
 * The take-profit ladder: a bar that shows how the size is shared, presets, and one row per
 * target with its R, dollars and lots. `commit="blur"` for a placed order or open position
 * (each edit is applied once), `"change"` for the ticket.
 */
export function TargetLadder({
  rows,
  dir,
  entry,
  risk,
  qtys,
  contracts,
  step,
  error,
  unit,
  pointValue,
  fmtPx,
  locked = false,
  commit,
  onPrice,
  onPct,
  onRemove,
  onAdd,
  onPreset,
}: {
  rows: LadderRow[];
  dir: "LONG" | "SHORT";
  entry: number;
  /** Points between entry and the initial stop; R is measured against it. */
  risk: number;
  qtys: number[];
  contracts: number;
  /** Smallest tradable size, e.g. 1 contract or 0.01 lots. */
  step: number;
  /** Why the last change was refused; shown right here, not in the status line. */
  error?: string;
  unit: string;
  pointValue: number;
  fmtPx: (n: number) => string;
  locked?: boolean;
  commit: "change" | "blur";
  onPrice: (i: number, v: string) => void;
  onPct: (i: number, v: string) => void;
  onRemove: (i: number) => void;
  onAdd: () => void;
  onPreset: (pcts: number[]) => void;
}) {
  const hidden = usePrivacy();
  const set = rows.filter((r) => r.price.trim());
  const pcts = set.map((r) => num(r.pct));
  const used = pcts.reduce((a, b) => a + b, 0);
  const rest = Math.max(0, 100 - used);
  const over = used > 100;
  const d = dir === "LONG" ? 1 : -1;
  const preset = LADDER_PRESETS.find(
    (p) => p.pcts.length === pcts.length && p.pcts.every((v, i) => v === pcts[i]),
  );
  // a split needs at least one step of size per target (1 NQ contract can't take two targets)
  const sized = contracts > 0;
  const fits = (p: number[]) => !sized || splitTargets(contracts, p, step).every((q) => q > 0);
  const canAdd = !sized || contracts >= (rows.length + 1) * step - 1e-9;
  const restQty = Number((contracts - qtys.reduce((a, b) => a + b, 0)).toFixed(4));

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <span className="text-meta text-muted-foreground">Take-Profit</span>
        <span
          className={cn(
            "text-meta tabular-nums",
            over ? " text-loss-text" : "text-muted-foreground",
          )}
        >
          {locked
            ? "Anteile fest nach TP1"
            : over
              ? `${used} % – über 100 %`
              : !set.length
                ? "optional"
                : rest
                  ? `${rest} % Runner`
                  : "100 % verteilt"}
        </span>
      </div>

      {set.length > 0 && (
        <div className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-muted" aria-hidden>
          {pcts.map((p, i) => (
            <div
              key={i}
              className={SHADE[i] ?? SHADE[2]}
              style={{ width: `${Math.min(100, p)}%` }}
            />
          ))}
          {rest > 0 && (
            <div
              className="bg-[repeating-linear-gradient(135deg,var(--muted-foreground)_0_2px,transparent_2px_5px)] opacity-30"
              style={{ width: `${rest}%` }}
            />
          )}
        </div>
      )}

      {!locked && (
        <div className="grid grid-cols-4 gap-1">
          {LADDER_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={preset === p}
              disabled={!fits(p.pcts)}
              title={
                fits(p.pcts) ? undefined : `${contracts} ${unit} reichen nicht für diese Aufteilung`
              }
              onClick={() => onPreset(p.pcts)}
              className={cn(
                "whitespace-nowrap rounded-md border px-1 py-1 text-meta tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
                preset === p && "border-profit/50 bg-profit/10 text-profit",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        {rows.map((row, i) => {
          const price = row.filled ?? num(row.price);
          const move = price > 0 && entry > 0 ? (price - entry) * d : 0;
          const r = risk > 0 ? move / risk : 0;
          const qty = qtys[i] ?? 0;
          const usd = move * pointValue * qty;
          const done = row.filled != null;
          const field = (value: string, on: (v: string) => void) =>
            commit === "blur"
              ? {
                  defaultValue: value,
                  onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                    if (e.target.value !== value) on(e.target.value);
                  },
                  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  },
                }
              : { value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => on(e.target.value) };
          return (
            <div
              key={i}
              className={cn(
                "rounded-lg border px-2 py-1.5 transition-colors",
                done ? "border-profit/30 bg-profit/5" : "bg-card",
              )}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-md text-meta text-white",
                    SHADE[i] ?? SHADE[2],
                  )}
                  title={`TP${i + 1}`}
                >
                  {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <Input
                  key={commit === "blur" ? `p${done ? fmtPx(row.filled!) : row.price}` : "p"}
                  aria-label={`TP${i + 1} Preis`}
                  inputMode="decimal"
                  placeholder="Preis"
                  disabled={done}
                  className="h-9 min-w-0 flex-1 px-2 font-mono text-body"
                  {...field(done ? fmtPx(row.filled!) : row.price, (v) => onPrice(i, v))}
                />
                <div className="relative w-[3.75rem] shrink-0">
                  <Input
                    key={commit === "blur" ? `q${row.pct}` : "q"}
                    aria-label={`TP${i + 1} Anteil in Prozent`}
                    inputMode="numeric"
                    disabled={locked}
                    className="h-9 px-2 pr-4 text-right font-mono text-body"
                    {...field(row.pct, (v) => onPct(i, v))}
                  />
                  <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-meta text-muted-foreground">
                    %
                  </span>
                </div>
                {!locked && (rows.length > 1 || row.price.trim()) ? (
                  <button
                    type="button"
                    aria-label={`TP${i + 1} entfernen`}
                    onClick={() => onRemove(i)}
                    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <span className="w-6 shrink-0" />
                )}
              </div>
              {price > 0 && (
                <div className="mt-1 flex items-center justify-between pl-[30px] font-mono text-meta tabular-nums">
                  <span className={cn(move < 0 ? "text-loss-text" : "text-muted-foreground")}>
                    {done ? "gefüllt · " : ""}
                    {r >= 0 ? "" : "−"}
                    {Math.abs(r).toFixed(1)}R · {qty} {unit}
                  </span>
                  <span className={cn(usd >= 0 ? "text-profit" : "text-loss-text")}>
                    {hidden ? "••••" : `${usd >= 0 ? "+" : "−"}$${Math.abs(usd).toFixed(2)}`}
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {set.length > 0 && rest > 0 && !over && (
          <div className="flex items-center justify-between rounded-lg border border-dashed px-2 py-1.5 text-meta text-muted-foreground">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2 rounded-full bg-muted-foreground/40" />
              Runner {rest} %{restQty > 0 ? ` · ${restQty} ${unit}` : ""}
            </span>
            <span className="whitespace-nowrap">läuft weiter</span>
          </div>
        )}

        {!locked && rows.length < 3 && (
          <button
            type="button"
            onClick={onAdd}
            disabled={!canAdd}
            className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed py-1.5 text-meta text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:text-muted-foreground"
          >
            <Plus className="size-3.5" /> TP{rows.length + 1} hinzufügen
          </button>
        )}
        {!locked && rows.length < 3 && !canAdd && (
          <p className="text-meta leading-snug text-muted-foreground">
            Für TP{rows.length + 1} brauchst du mindestens{" "}
            {Number(((rows.length + 1) * step).toFixed(4))} {unit} (jetzt {contracts}).
            {step >= 1 ? " Kontrakte erhöhen (ggf. Hebel) oder MNQ/MES wählen." : " Lots erhöhen."}
          </p>
        )}
        {!locked && rows.length >= 3 && (
          <p className="text-meta leading-snug text-muted-foreground">
            Maximal 3 Ziele (TP1–TP3): mehr Stufen machen den Plan unübersichtlich.
          </p>
        )}
        {error && <p className="text-meta leading-snug text-loss-text">{error}</p>}
      </div>
    </div>
  );
}
