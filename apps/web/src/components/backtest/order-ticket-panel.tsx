"use client";
import { ArrowDown, ArrowUp, Check, ChevronDown } from "lucide-react";
import { splitTargets, type ContractSpec, type Direction, type OrderType } from "@/lib/backtest";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SetupTag } from "./deliberate-practice-bar";
import { Field, fmtPx, num, Segmented, ToolbarButton } from "./panel-parts";
import { TargetLadder } from "./target-ladder";
import { useMoney } from "@/lib/use-money";

/** Buy / Sell tiles above the ticket, TradingView order-panel style. */
export function OrderSideToggle({
  side,
  busy,
  market,
  onSide,
}: {
  side: Direction;
  /** a position or order is open: the side cannot change */
  busy: boolean;
  market: number;
  onSide: (dir: Direction) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5 p-3 pb-2">
        {(["SHORT", "LONG"] as const).map((d) => {
          const active = side === d;
          const tone = d === "LONG" ? "profit" : "loss";
          return (
            <button
              key={d}
              type="button"
              disabled={busy}
              aria-pressed={active}
              aria-keyshortcuts={d === "LONG" ? "B" : "S"}
              onClick={() => onSide(d)}
              className={cn(
                "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-50",
                active
                  ? tone === "profit"
                    ? "border-profit bg-profit/15"
                    : "border-loss bg-loss/15"
                  : "border-border hover:bg-accent",
              )}
            >
              <span
                className={cn(
                  "flex items-center gap-1 text-meta",
                  tone === "profit" ? "text-profit" : "text-loss-text",
                )}
              >
                {d === "LONG" ? (
                  <ArrowUp aria-hidden className="size-3.5" />
                ) : (
                  <ArrowDown aria-hidden className="size-3.5" />
                )}
                {d === "LONG" ? "Kaufen" : "Verkaufen"}
                <kbd className="font-normal text-muted-foreground">{d === "LONG" ? "B" : "S"}</kbd>
                {active && <Check aria-hidden className="size-3.5" />}
              </span>
              <span className="font-mono text-body tabular-nums">
                {market ? fmtPx(market) : "–"}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

type TicketRow = { price: string; pct: string };

/** The entry form: setup tag, bias, order type, price / stop / take-profit ladder, size, place button. */
export function OrderTicketPanel({
  contract,
  spec,
  side,
  playbooks,
  setupTag,
  setSetupTag,
  trigger,
  setTrigger,
  biasOpen,
  setBiasOpen,
  bias,
  setBias,
  why,
  setWhy,
  otype,
  onOtype,
  priceIn,
  setPriceIn,
  slIn,
  setSlIn,
  tpIn,
  setTpIn,
  tp1Pct,
  setTp1Pct,
  extraTps,
  setExtraTps,
  ticketEntry,
  ticketSl,
  ticketQty,
  ticketRisk,
  ticketError,
  maxQty,
  qtyIn,
  setQtyIn,
  affordOk,
  addTarget,
  ticketPreset,
  removeTicketRow,
  onReseed,
  onPlace,
}: {
  contract: string;
  spec: ContractSpec;
  side: Direction;
  playbooks: { id: string; name: string }[];
  setupTag: string;
  setSetupTag: (v: string) => void;
  trigger: string;
  setTrigger: (v: string) => void;
  biasOpen: boolean;
  setBiasOpen: (v: boolean) => void;
  bias: string;
  setBias: (v: string) => void;
  why: string;
  setWhy: (v: string) => void;
  otype: OrderType;
  /** picks the order type (and seeds the price field when switching away from market) */
  onOtype: (t: OrderType) => void;
  priceIn: string;
  setPriceIn: (v: string) => void;
  slIn: string;
  setSlIn: (v: string) => void;
  tpIn: string;
  setTpIn: (v: string) => void;
  tp1Pct: string;
  setTp1Pct: (v: string) => void;
  extraTps: TicketRow[];
  setExtraTps: (rows: TicketRow[]) => void;
  ticketEntry: number;
  ticketSl: number;
  ticketQty: number;
  ticketRisk: number;
  ticketError: string;
  /** largest affordable size at the ticket's entry */
  maxQty: number;
  qtyIn: string;
  setQtyIn: (v: string) => void;
  affordOk: boolean;
  addTarget: () => void;
  ticketPreset: (pcts: number[]) => void;
  removeTicketRow: (i: number) => void;
  onReseed: () => void;
  onPlace: () => void;
}) {
  const money = useMoney();
  return (
    <div className="space-y-3 px-3 pb-3">
      <SetupTag
        playbooks={playbooks}
        setup={setupTag}
        onSetup={setSetupTag}
        trigger={trigger}
        onTrigger={setTrigger}
      />
      <button
        type="button"
        aria-expanded={biasOpen}
        aria-controls="bias-why"
        onClick={() => setBiasOpen(!biasOpen)}
        className="flex w-full items-center gap-2 rounded-md border px-3 py-1.5 text-left text-meta hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring"
      >
        <ChevronDown
          aria-hidden
          className={cn("size-3.5 shrink-0 transition-transform", biasOpen && "rotate-180")}
        />
        <span className="font-semibold">Bias & Begründung</span>
        <span className="ml-auto truncate text-muted-foreground">
          Bias:{" "}
          {bias === "bearish"
            ? "Bearish"
            : bias === "bullish"
              ? "Bullish"
              : bias === "neutral"
                ? "Neutral"
                : "–"}
          {why.trim() ? (
            <>
              {" "}
              · Begründung <Check aria-hidden="true" className="inline size-3" />
            </>
          ) : null}
        </span>
      </button>
      {biasOpen && (
        <div id="bias-why" className="space-y-3">
          <Segmented className="w-full">
            {(["bearish", "neutral", "bullish"] as const).map((b) => (
              <ToolbarButton
                key={b}
                className="h-9 flex-1 text-body"
                active={bias === b}
                onClick={() => setBias(bias === b ? "" : b)}
              >
                {b === "bearish" ? (
                  <>
                    <ArrowDown aria-hidden="true" className="mr-1 inline size-3" />
                    Bearish
                  </>
                ) : b === "bullish" ? (
                  <>
                    <ArrowUp aria-hidden="true" className="mr-1 inline size-3" />
                    Bullish
                  </>
                ) : (
                  "Neutral"
                )}
              </ToolbarButton>
            ))}
          </Segmented>
          <Textarea
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            rows={3}
            placeholder="Warum dieser Trade? Was erwarte ich?"
            className="text-body"
          />
        </div>
      )}
      <Segmented className="w-full">
        {(["market", "limit", "stop"] as const).map((t) => (
          <ToolbarButton key={t} className="flex-1" active={otype === t} onClick={() => onOtype(t)}>
            {t === "market" ? "Market" : t === "limit" ? "Limit" : "Stop"}
          </ToolbarButton>
        ))}
      </Segmented>
      {otype !== "market" && (
        <Field label="Preis">
          <Input
            value={priceIn}
            onChange={(e) => setPriceIn(e.target.value)}
            inputMode="decimal"
            className="h-8 font-mono text-body"
          />
        </Field>
      )}
      <Field
        label="Stop-Loss"
        hint={
          ticketSl > 0 && ticketEntry > 0
            ? `${fmtPx(Math.abs(ticketEntry - ticketSl))} Pkt`
            : undefined
        }
      >
        <Input
          value={slIn}
          onChange={(e) => setSlIn(e.target.value)}
          inputMode="decimal"
          className="h-8 font-mono text-body"
        />
      </Field>
      <TargetLadder
        rows={[{ price: tpIn, pct: tp1Pct }, ...extraTps]}
        dir={side}
        entry={ticketEntry}
        risk={Math.abs(ticketEntry - ticketSl)}
        qtys={splitTargets(
          Math.max(0, ticketQty),
          [{ price: tpIn, pct: tp1Pct }, ...extraTps].map((r) => num(r.pct)),
          spec.step,
        )}
        contracts={Math.max(0, ticketQty)}
        step={spec.step}
        unit={spec.unit}
        pointValue={spec.pointValue}
        fmtPx={fmtPx}
        commit="change"
        onPrice={(i, v) =>
          i === 0
            ? setTpIn(v)
            : setExtraTps(extraTps.map((r, j) => (j === i - 1 ? { ...r, price: v } : r)))
        }
        onPct={(i, v) =>
          i === 0
            ? setTp1Pct(v)
            : setExtraTps(extraTps.map((r, j) => (j === i - 1 ? { ...r, pct: v } : r)))
        }
        onRemove={removeTicketRow}
        onAdd={() => (tpIn.trim() ? addTarget() : ticketPreset([100]))}
        onPreset={ticketPreset}
      />
      <div className="grid grid-cols-2 gap-2">
        <Field label={spec.unit} hint={`max ${maxQty} · ${qtyIn.trim() ? "manuell" : "auto"}`}>
          <Input
            value={qtyIn}
            onChange={(e) => setQtyIn(e.target.value)}
            inputMode={spec.step < 1 ? "decimal" : "numeric"}
            placeholder={String(Math.max(0, ticketQty))}
            className="h-8 font-mono text-body"
          />
        </Field>
        <div className="rounded-lg bg-muted px-3 py-1.5">
          <div className="text-meta text-muted-foreground">Risiko</div>
          <div className="font-mono text-body tabular-nums text-loss-text">
            {ticketRisk ? money(-ticketRisk) : "–"}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onReseed()}
        className="inline-flex min-h-6 items-center text-meta text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        SL/TP aus ATR neu setzen
      </button>
      <div className="sticky bottom-0 -mx-3 space-y-2 border-t bg-card px-3 py-3">
        {ticketError && (
          <p role="alert" className="text-meta text-loss-text">
            {ticketError}
          </p>
        )}
        <Button
          className={cn(
            "w-full text-white",
            side === "LONG" ? "bg-profit hover:bg-profit/90" : "bg-loss hover:bg-loss/90",
          )}
          disabled={!!ticketError}
          onClick={onPlace}
        >
          {!affordOk ? (
            "Zu wenig Kapital"
          ) : (
            <>
              {side === "LONG" ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}
              {side === "LONG" ? "Kaufen" : "Verkaufen"} {Math.max(0, ticketQty)} {contract}{" "}
              {otype === "market"
                ? "Market"
                : `${otype === "limit" ? "Limit" : "Stop"} @ ${priceIn}`}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
