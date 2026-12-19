"use client";

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { assetFor, OTHER_KEY, periodKey } from "@/lib/outlook-assets";
import type { Rulebook, RulebookStatus } from "@/lib/rulebook";
import {
  eqChipState,
  minRrFor,
  stopoutBuffer,
  type AddCheckEntry,
  type AddKind,
} from "@/lib/trade-gates";
import { addAllowedR } from "@/lib/plan-validator";
import { postJson, useApi } from "@/lib/use-api";
import { fmtNumber } from "@/lib/utils";
import { AddCheck } from "./add-check";
import type { LinkableTrade, TradePlan } from "./types";

/** Minutes tick over without a reload; one render per 30 s is enough for a minute countdown. */
function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const NOTE =
  "flex flex-wrap items-center gap-2 rounded-lg border border-warn-border bg-warn-bg p-3 text-body text-warn-text";

/**
 * The top of the Management block while a position of the plan is open: the stop-out buffer
 * (WB-18), the Add and Partial checks (WB-17) and the equilibrium reminder (WB-19, off by default).
 */
export function InTrade({
  plan,
  trade,
  rb,
  status,
  perPoint,
  riskUsd,
  onChanged,
}: {
  plan: TradePlan;
  trade: LinkableTrade;
  rb: Rulebook;
  status: RulebookStatus;
  perPoint: number | null;
  riskUsd: number | null;
  onChanged: () => void;
}) {
  const now = useNow();
  const [calm, setCalm] = useState(false);
  const [check, setCheck] = useState<AddKind | null>(null);
  // this plan's own trade is one of the open positions
  const buffer = stopoutBuffer(
    now,
    status.lastClosed ?? null,
    rb.stopoutBufferMin,
    status.positions.length,
  );
  return (
    <div className="mb-3 space-y-2 border-b pb-3">
      {buffer.active && !calm && (
        <div role="status" className={NOTE}>
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Stopped out {buffer.ago} min ago. No changes to your other positions for {buffer.left}{" "}
            more {buffer.left === 1 ? "minute" : "minutes"}.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => setCalm(true)}>
            I&apos;m calm
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setCheck("add")}>
          Add
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setCheck("partial")}>
          Partial
        </Button>
      </div>
      {plan.targets.length > 0 && (
        <p className="text-meta text-muted-foreground">
          Planned target hit? Euphoria disguises itself as conviction at peak profit — book what the
          calm plan says (036 p. 9).
        </p>
      )}
      {rb.eqChip && <EquilibriumChip plan={plan} band={rb.eqBand} />}
      {check && (
        <AddCheck
          kind={check}
          direction={plan.direction}
          avgEntry={trade.avgEntry}
          quantity={trade.quantity}
          stop={trade.stopLoss ?? plan.stop}
          target={plan.targets[0]?.price ?? null}
          perPoint={perPoint}
          originalRisk={riskUsd}
          minRr={minRrFor(rb, plan.symbol)}
          addAfterR={addAllowedR(plan.steps)}
          onClose={() => setCheck(null)}
          onLog={async (entry: AddCheckEntry) => {
            await postJson(
              `/api/plans/${plan.id}`,
              { addChecks: [...plan.addChecks, entry] },
              "PATCH",
            );
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/**
 * A reminder at the middle of the plan's range. The range is the inner range of the outlook of
 * the plan's asset; there is no live price feed, so the price is typed in. Dismiss stays in this
 * browser only.
 */
function EquilibriumChip({ plan, band }: { plan: TradePlan; band: [number, number] }) {
  const asset = assetFor(plan.symbol);
  const period = periodKey(plan.horizon, new Date(plan.plannedAt));
  const { data } = useApi<{ outlook: { innerHigh: number | null; innerLow: number | null } }>(
    asset === OTHER_KEY
      ? null
      : `/api/outlooks?asset=${encodeURIComponent(asset)}&horizon=${plan.horizon}&period=${period}`,
  );
  const key = `eq-chip-dismissed:${plan.id}`;
  const [dismissed, setDismissed] = useState(false);
  const [price, setPrice] = useState("");
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(key) === "1");
    } catch {
      // storage blocked: the chip simply shows again
    }
  }, [key]);
  const typed = Number(price.replace(",", "."));
  const state = eqChipState({
    enabled: true,
    dismissed,
    high: data?.outlook.innerHigh ?? null,
    low: data?.outlook.innerLow ?? null,
    price: price.trim() !== "" && Number.isFinite(typed) ? typed : null,
    band,
  });
  if (state.level === null || dismissed) return null;
  const hide = () => {
    setDismissed(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // storage blocked
    }
  };
  return (
    <div className="space-y-2">
      <label className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
        Equilibrium {fmtNumber(state.level, 2)}. Price now
        <Input
          inputMode="decimal"
          className="h-8 w-28 font-mono"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      {state.show && (
        <div role="status" className={NOTE}>
          <span className="min-w-0 flex-1">
            At equilibrium of your range: partials per your plan?
          </span>
          <Button type="button" size="sm" variant="outline" onClick={hide}>
            Noted
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={hide}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}
