"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { Textarea } from "@/components/ui/textarea";
import type { Horizon } from "@/lib/outlook-assets";
import { parseSymbolList, TOP_WATCHLIST } from "@/lib/plan-validator";
import { postJson } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import type { Playbook } from "./types";

const MAX = 10;

function Chip({
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "focus-ring rounded-md border px-3 py-1 text-meta transition-colors hover:bg-accent",
        active &&
          "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground hover:bg-[var(--selected-bg)]",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Up to 10 plan drafts in one request: one per symbol, with the horizon, direction, strategy and
 * context they share. The levels and scenarios are filled in per plan afterwards.
 */
export function BatchPlanModal({
  horizon: initialHorizon,
  playbooks,
  onClose,
  onCreated,
}: {
  horizon: Horizon;
  playbooks: Playbook[];
  onClose: () => void;
  onCreated: (ids: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [horizon, setHorizon] = useState<Horizon>(initialHorizon);
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [playbookId, setPlaybookId] = useState(
    () => playbooks.find((p) => p.isFocusSetup)?.id ?? "",
  );
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const symbols = parseSymbolList(text);
  const tooMany = symbols.length > MAX;

  async function create() {
    setBusy(true);
    setError("");
    try {
      const { ids } = await postJson<{ ids: string[] }>("/api/plans", {
        symbols,
        horizon,
        direction,
        ...(playbookId ? { playbookId } : {}),
        ...(context.trim() ? { context: context.trim() } : {}),
      });
      onCreated(ids);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the plans. Try again.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Plan several assets</DialogTitle>
          <DialogDescription>
            One draft per symbol, up to {MAX}. Fill in levels and scenarios in each draft.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <label className="grid gap-1 text-meta text-muted-foreground">
            Symbols
            <Input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="BTC ETH SOL XRP"
              aria-invalid={tooMany || undefined}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setText(TOP_WATCHLIST.join(" "))}
            >
              Top 10 Watchlist
            </Button>
            <span
              className={cn(
                "text-meta tabular-nums",
                tooMany ? "text-danger-text" : "text-muted-foreground",
              )}
            >
              {symbols.length} of {MAX}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-meta text-muted-foreground">Horizon</span>
            {(["daily", "weekly"] as const).map((h) => (
              <Chip key={h} active={horizon === h} onClick={() => setHorizon(h)}>
                {h === "daily" ? "Daily" : "Weekly"}
              </Chip>
            ))}
            <span className="ml-3 mr-1 text-meta text-muted-foreground">Direction</span>
            {(["long", "short"] as const).map((d) => (
              <Chip key={d} active={direction === d} onClick={() => setDirection(d)}>
                {d === "long" ? "Long" : "Short"}
              </Chip>
            ))}
          </div>

          <label className="grid gap-1 text-meta text-muted-foreground">
            Strategy
            <OptionSelect
              aria-label="Strategy"
              className="h-9 w-full"
              value={playbookId}
              onValueChange={setPlaybookId}
            >
              <option value="">No strategy</option>
              {playbooks.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isFocusSetup ? " (focus)" : ""}
                </option>
              ))}
            </OptionSelect>
          </label>

          <label className="grid gap-1 text-meta text-muted-foreground">
            Shared context (optional, one point per line)
            <Textarea
              rows={3}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="The market read that holds for every asset this week"
            />
          </label>

          {tooMany && (
            <p role="alert" className="text-meta text-danger-text">
              At most {MAX} symbols at once.
            </p>
          )}
          {error && (
            <p role="alert" className="text-meta text-danger-text">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t pt-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || symbols.length === 0 || tooMany} onClick={() => void create()}>
            Create {symbols.length || ""} {symbols.length === 1 ? "plan" : "plans"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
