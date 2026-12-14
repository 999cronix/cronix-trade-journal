"use client";

import { useId, useMemo, useState } from "react";
import { X } from "lucide-react";
import { MonetaryField } from "@/components/privacy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseQuickTradeLine, withQuickLine } from "@/lib/quick-trade-parser";
import { postJson, useApi } from "@/lib/use-api";
import { readDraft, useUnsavedDraft } from "@/lib/use-unsaved-draft";
import { parseDecimal, toLocalInputValue } from "@/lib/utils";

import { AccountPicker } from "./account-picker";
import { fmtNumber } from "@/lib/utils";

interface ManualLeg {
  datetime: string;
  side: "buy" | "sell";
  quantity: string;
  price: string;
  fee: string;
}

export interface ManualStart {
  accountId?: string;
  symbol?: string;
  side?: "buy" | "sell";
  quantity?: string;
  price?: string;
  /** datetime-local value */
  datetime?: string;
  notes?: string;
}

interface OpenTrade {
  key: string;
  symbol: string;
  direction: "long" | "short";
  openedAt: string;
  openQuantity: number;
  avgEntry: number;
}

interface QuickDraft extends Record<string, unknown> {
  line: string;
  symbol: string;
  price: string;
  quantity: string;
  notes: string;
}

export function ManualTradeEntry({
  onSaved,
  endpoint = "/api/executions",
  start,
  draftKey = "quick-trade",
}: {
  onSaved: (result: { tradeKey?: string | null }) => void;
  /** Where the fills are posted; a plan uses its own so the plan is closed out with them. */
  endpoint?: string;
  /** Values the form opens with, e.g. from a trade plan. */
  start?: ManualStart;
  /** localStorage name of the unsaved draft; one per place the form lives. Unused when `start` is set. */
  draftKey?: string;
}) {
  // A draft survives an accidental close or reload (localStorage only); plan-started forms skip it.
  const [saved] = useState(() =>
    start || typeof window === "undefined" ? null : readDraft<QuickDraft>(localStorage, draftKey),
  );
  const [accountId, setAccountId] = useState(start?.accountId ?? "");
  const [symbol, setSymbol] = useState(start?.symbol ?? saved?.symbol ?? "");
  const [notes, setNotes] = useState(start?.notes ?? saved?.notes ?? "");
  const [line, setLine] = useState(saved?.line ?? "");
  // Starts as a single entry leg — an open position, the common case when you log a trade while
  // it's still running. Click "Add execution" to add the exit (or more entries) and close it.
  const [legs, setLegs] = useState<ManualLeg[]>([
    {
      datetime: start?.datetime ?? "",
      side: start?.side ?? "buy",
      quantity: start?.quantity ?? saved?.quantity ?? "",
      price: start?.price ?? saved?.price ?? "",
      fee: "",
    },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [joinConfirmed, setJoinConfirmed] = useState(false);
  const fieldId = useId();
  const openTrades = useApi<{ trades: OpenTrade[] }>(
    accountId
      ? `/api/trades?view=list&status=open&accounts=${encodeURIComponent(accountId)}`
      : null,
  );

  const draftValue = useMemo<QuickDraft>(
    () => ({
      line,
      symbol,
      price: legs[0]?.price ?? "",
      quantity: legs[0]?.quantity ?? "",
      notes,
    }),
    [line, symbol, legs, notes],
  );
  const { discard } = useUnsavedDraft(draftKey, draftValue, !start);
  const quick = line.trim() ? parseQuickTradeLine(line) : null;

  const applyQuickLine = (value: string) => {
    setLine(value);
    const parsed = parseQuickTradeLine(value);
    if (!parsed.ok) return;
    setSymbol(parsed.symbol);
    setLegs((current) =>
      current.map((leg, i) =>
        i === 0
          ? {
              ...leg,
              side: parsed.direction === "long" ? "buy" : "sell",
              price: String(parsed.entry),
              quantity: parsed.quantity !== undefined ? String(parsed.quantity) : leg.quantity,
              datetime: leg.datetime || toLocalInputValue(new Date().toISOString()),
            }
          : leg,
      ),
    );
    setNotes((current) => withQuickLine(current, parsed));
  };

  const setLeg = (index: number, patch: Partial<ManualLeg>) =>
    setLegs((current) => current.map((leg, i) => (i === index ? { ...leg, ...patch } : leg)));

  const validLegs = legs.filter(
    (leg) => leg.datetime && parseDecimal(leg.quantity) > 0 && leg.price !== "",
  );
  const valid = accountId && symbol && validLegs.length > 0;
  // Net signed quantity across valid legs. Zero (both sides present, fully offsetting) means the
  // save will close the position; anything else — including just one entry leg — leaves it open.
  const netQuantity = validLegs.reduce(
    (sum, leg) => sum + (leg.side === "buy" ? 1 : -1) * parseDecimal(leg.quantity),
    0,
  );
  const willCloseTrade = validLegs.length > 0 && Math.abs(netQuantity) < 1e-9;

  // Executions are matched into trades strictly by their saved time, not by the order they're
  // listed here — an out-of-order or same-minute pair (this input has no seconds) can silently
  // split into the wrong trades (e.g. a same-day buy-then-sell reordered into a phantom short plus
  // a position stuck open). Requiring each listed execution strictly after the previous one rules
  // that out.
  const chronologyError = (() => {
    for (let i = 1; i < validLegs.length; i++) {
      if (new Date(validLegs[i]!.datetime) <= new Date(validLegs[i - 1]!.datetime))
        return "Each execution must be at a later time than the one above it (at least a minute apart) — otherwise they can be matched in the wrong order and split into the wrong trades.";
    }
    return null;
  })();

  // Fills are matched into trades by symbol and time, so an older position that is still open in
  // the same symbol takes these fills in: they are netted against it (FIFO can even turn a loss
  // into a win), the trade shows fills you did not enter here and the notes are appended to it.
  const lastLeg = validLegs.reduce((latest, leg) => Math.max(latest, Date.parse(leg.datetime)), 0);
  const swallowedBy = (openTrades.data?.trades ?? []).find(
    (trade) =>
      trade.symbol === symbol.trim().toUpperCase() &&
      (validLegs.length === 0 || Date.parse(trade.openedAt) <= lastLeg),
  );
  const joinBlocked = !!swallowedBy && !joinConfirmed;

  const save = async () => {
    if (busy) return;
    if (!valid) {
      setError("Choose an account and enter a symbol, date, quantity and price first.");
      return;
    }
    if (chronologyError || joinBlocked) return;
    setBusy(true);
    setError("");
    try {
      const result = await postJson<{ tradeKey?: string | null }>(endpoint, {
        accountId,
        ...(notes.trim() ? { notes } : {}),
        executions: validLegs.map((leg) => ({
          symbol,
          side: leg.side,
          quantity: parseDecimal(leg.quantity),
          price: parseDecimal(leg.price),
          fee: leg.fee === "" ? 0 : parseDecimal(leg.fee),
          executedAt: new Date(leg.datetime).toISOString(),
        })),
      });
      discard();
      onSaved(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the trade. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-3"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          void save();
        }
      }}
    >
      {saved && !start && (
        <p role="status" className="text-meta text-muted-foreground">
          Restored your unsaved draft.
        </p>
      )}
      <div>
        <Label htmlFor={`${fieldId}-line`} className="mb-1 block text-meta text-muted-foreground">
          Quick entry
        </Label>
        <Input
          id={`${fieldId}-line`}
          value={line}
          onChange={(event) => applyQuickLine(event.target.value)}
          placeholder="NQ long 21500 sl 21450 tp 21600 2x…"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${fieldId}-line-hint`}
        />
        <p id={`${fieldId}-line-hint`} className="mt-1 text-meta text-muted-foreground">
          {quick?.ok ? (
            <>
              {quick.direction === "long" ? "Long" : "Short"} {quick.symbol} @ {quick.entry}
              {quick.stopDistance !== undefined && ` · stop ${quick.stopDistance} away`}
              {quick.rewardR !== undefined && ` · target ${quick.rewardR.toFixed(1)}R`}
              {quick.quantity === undefined && " · add a quantity like 2x"}
              {quick.warnings.map((warning) => (
                <span key={warning} className="ml-1 text-danger-text">
                  {warning}
                </span>
              ))}
            </>
          ) : quick ? (
            quick.error
          ) : (
            "Symbol, long or short, entry, then optional sl, tp, 2x and 1R. Fills the fields below."
          )}
        </p>
      </div>
      <AccountPicker value={accountId} onChange={setAccountId} kind="manual" />
      <div>
        <Label htmlFor={`${fieldId}-symbol`} className="mb-1 block text-meta text-muted-foreground">
          Symbol
        </Label>
        <Input
          id={`${fieldId}-symbol`}
          value={symbol}
          onChange={(event) => setSymbol(event.target.value.toUpperCase())}
          placeholder="AAPL, ESZ6, BTCUSDT…"
        />
      </div>
      <div className="manual-executions space-y-3">
        {legs.map((leg, index) => (
          <fieldset
            key={index}
            className="manual-execution-row grid min-w-0 gap-2 rounded-lg border p-3"
          >
            <legend className="flex items-center gap-2 px-1 text-meta text-muted-foreground">
              Execution {index + 1}
              {legs.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLegs((current) => current.filter((_, i) => i !== index))}
                  aria-label={`Remove execution ${index + 1}`}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </legend>
            <label className="manual-execution-date grid min-w-0 gap-1 text-meta text-muted-foreground">
              Date & time
              <Input
                type="datetime-local"
                value={leg.datetime}
                onChange={(event) => setLeg(index, { datetime: event.target.value })}
              />
            </label>
            <div className="grid min-w-0 gap-1 text-meta text-muted-foreground">
              <span id={`${fieldId}-execution-side-${index}`}>Side</span>
              <Select
                value={leg.side}
                onValueChange={(value) => setLeg(index, { side: value as "buy" | "sell" })}
              >
                <SelectTrigger aria-labelledby={`${fieldId}-execution-side-${index}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="buy">Buy</SelectItem>
                  <SelectItem value="sell">Sell</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="grid min-w-0 gap-1 text-meta text-muted-foreground">
              Quantity
              <Input
                placeholder="qty"
                inputMode="decimal"
                value={leg.quantity}
                onChange={(event) => setLeg(index, { quantity: event.target.value })}
              />
            </label>
            <label className="grid min-w-0 gap-1 text-meta text-muted-foreground">
              Price
              <MonetaryField>
                <Input
                  placeholder="price"
                  inputMode="decimal"
                  value={leg.price}
                  onChange={(event) => setLeg(index, { price: event.target.value })}
                />
              </MonetaryField>
            </label>
            <label className="grid min-w-0 gap-1 text-meta text-muted-foreground">
              Fee
              <MonetaryField>
                <Input
                  placeholder="fee"
                  inputMode="decimal"
                  value={leg.fee}
                  onChange={(event) => setLeg(index, { fee: event.target.value })}
                />
              </MonetaryField>
            </label>
          </fieldset>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${fieldId}-notes`}>Notes (optional)</Label>
        <textarea
          id={`${fieldId}-notes`}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={100000}
          rows={4}
          placeholder="Your setup, why you took the trade, or what you learned…"
          className="flex w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-body focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
        />
        <p className="text-meta text-muted-foreground">
          Markdown supported. Notes are saved with the trade; existing notes are kept when adding to
          an open position.
        </p>
      </div>
      {validLegs.length > 0 && (
        <p className="flex items-center gap-2 text-meta text-muted-foreground">
          <Badge variant={willCloseTrade ? "outline" : "secondary"}>
            {willCloseTrade ? "CLOSED" : "OPEN"}
          </Badge>
          {willCloseTrade
            ? "Buys and sells net to zero — this saves as a closed trade."
            : "Still a net position — this saves as an open trade. Add the exit above (or later, from the trade) once you close it."}
        </p>
      )}
      {swallowedBy && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-body"
        >
          <p className="">{symbol.trim().toUpperCase()} is still open in this account</p>
          <p className="text-meta text-muted-foreground">
            {swallowedBy.direction === "long" ? "Long" : "Short"}{" "}
            {fmtNumber(swallowedBy.openQuantity, 4)} @ {fmtNumber(swallowedBy.avgEntry, 4)} since{" "}
            {new Date(swallowedBy.openedAt).toLocaleString()}. Fills you save now are netted against
            it: they join that trade instead of creating a new one, its result is not the one you
            enter here, and your notes are appended to its notes. Close the open trade first, or
            pick a time before it.
          </p>
          <label className="flex items-center gap-2 text-meta">
            <input
              type="checkbox"
              checked={joinConfirmed}
              onChange={(event) => setJoinConfirmed(event.target.checked)}
            />
            Add to the open position anyway
          </label>
        </div>
      )}
      {chronologyError && (
        <p role="alert" className="text-body text-loss-text">
          {chronologyError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-body text-loss-text">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            setLegs((current) => {
              // Default a minute after the last dated leg, so a fresh execution starts in valid
              // chronological order instead of blank (see chronologyError above).
              const lastDated = [...current].reverse().find((leg) => leg.datetime);
              const datetime = lastDated
                ? toLocalInputValue(
                    new Date(new Date(lastDated.datetime).getTime() + 60_000).toISOString(),
                  )
                : "";
              return [...current, { datetime, side: "sell", quantity: "", price: "", fee: "" }];
            })
          }
        >
          Add execution
        </Button>
        <Button size="sm" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save trade (⌘↵)"}
        </Button>
      </div>
      <p className="text-meta text-muted-foreground">
        Dates and times use your device’s timezone. Executions matching an open position on{" "}
        {symbol || "the symbol"} are stitched into round trips automatically (
        {fmtNumber(validLegs.length, 0)} legs so far).
      </p>
    </fieldset>
  );
}
