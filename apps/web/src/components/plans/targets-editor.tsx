"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { planMetrics, type PlanLevels } from "@/lib/trade-plan";
import { targetLabel, type PlanTarget } from "@/lib/plan-lists";
import { cn, fmtNumber, parseDecimal } from "@/lib/utils";
import { useMoney } from "@/lib/use-money";

/** Numeric field that keeps what is being typed ("1.", empty) and reports only finite numbers. */
export function NumInput({
  value,
  onChange,
  className,
  ...props
}: { value: number | undefined; onChange: (n: number | undefined) => void } & Omit<
  React.ComponentProps<"input">,
  "value" | "onChange"
>) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    setText((prev) => {
      const parsed = prev.trim() ? parseDecimal(prev) : undefined;
      if (parsed === value) return prev;
      return value === undefined ? "" : String(value);
    });
  }, [value]);
  return (
    <input
      inputMode="decimal"
      {...props}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (!raw.trim()) onChange(undefined);
        else {
          const n = parseDecimal(raw);
          if (Number.isFinite(n)) onChange(n);
        }
      }}
      className={cn(
        "h-9 w-full rounded-md border bg-background px-2 font-mono text-body tabular-nums",
        className,
      )}
    />
  );
}

/** Any number of take-profits, labelled TP1..TPn by order, each with its planned R and $. */
export function TargetsEditor({
  value,
  onChange,
  plan,
  perPoint,
}: {
  value: PlanTarget[];
  onChange: (targets: PlanTarget[]) => void;
  plan: PlanLevels;
  perPoint: number | null;
}) {
  const money = useMoney();
  const update = (i: number, change: Partial<PlanTarget>) =>
    onChange(value.map((t, j) => (j === i ? { ...t, ...change } : t)));
  const move = (i: number, by: number) => {
    const to = i + by;
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const a = next[i],
      b = next[to];
    if (!a || !b) return;
    next[i] = b;
    next[to] = a;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {value.length === 0 && <p className="text-body text-muted-foreground">No targets yet.</p>}
      {value.map((t, i) => {
        const name = targetLabel(i);
        const m = planMetrics({ ...plan, target: t.price }, perPoint);
        return (
          <div
            key={i}
            className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[auto_1fr_1fr_1.5fr_auto] sm:items-center"
          >
            <span className="font-mono text-meta text-profit-text">{name}</span>
            <NumInput
              aria-label={`${name} price`}
              placeholder="Price"
              value={t.price}
              onChange={(price) => {
                if (price !== undefined) update(i, { price });
              }}
            />
            <NumInput
              aria-label={`${name} close percent`}
              placeholder="Close %"
              value={t.closePct}
              onChange={(closePct) => update(i, { closePct })}
            />
            <input
              aria-label={`${name} note`}
              placeholder="Note"
              value={t.note ?? ""}
              onChange={(e) => update(i, { note: e.target.value })}
              className="h-9 w-full rounded-md border bg-background px-2 text-body"
            />
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Move ${name} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Move ${name} down`}
                disabled={i === value.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(value.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
            <p className="text-meta tabular-nums text-muted-foreground sm:col-span-5">
              {m.error ? (
                <span className="text-loss-text">{m.error}</span>
              ) : (
                <>
                  R:R {m.rr === null ? "–" : `${fmtNumber(m.rr, 2)}R`} · reward{" "}
                  {m.rewardUsd === null ? "–" : money(m.rewardUsd)}
                </>
              )}
            </p>
          </div>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => onChange([...value, { price: plan.entry ?? 0 }])}
      >
        <Plus /> Add target
      </Button>
    </div>
  );
}
