"use client";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { ContractSpec, Direction, OrderType } from "@/lib/backtest";
import { EMOTIONS } from "@/lib/trade-plan";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge, Field, fmtPx, PanelCard, Row } from "./panel-parts";
import type { LastTrade, Pending, Pos } from "./types";
import { useMoney } from "@/lib/use-money";
import { useRedact } from "@/lib/use-money";

export const orderLabel = (dir: Direction, type: OrderType) =>
  `${dir === "LONG" ? "Buy" : "Sell"} ${type === "limit" ? "Limit" : type === "stop" ? "Stop" : "Market"}`;
// the stored emotion values stay English; the review shows these German labels
const EMOTION_LABELS: Record<string, string> = {
  Calm: "Ruhig",
  Focused: "Fokussiert",
  Confident: "Selbstsicher",
  Impatient: "Ungeduldig",
  Anxious: "Ängstlich",
  FOMO: "FOMO",
  Frustrated: "Frustriert",
  Tired: "Müde",
};

export type TradeReview = {
  playbookId: string;
  mistakes: string;
  learnings: string;
  thoughts: string;
  emotion: string | null;
  followedPlan: boolean | null;
};

/** The trade that just closed: its review is all the panel shows until it is saved. */
export function LastTradeReview({
  last,
  spec,
  review,
  setReview,
  playbooks,
  critique,
  critiqueBusy,
  onSave,
  onCritique,
  onSkip,
}: {
  last: LastTrade;
  spec: ContractSpec;
  review: TradeReview;
  setReview: (review: TradeReview) => void;
  playbooks: { id: string; name: string }[];
  critique: { text: string; sources: { id: string; title: string }[] } | null;
  critiqueBusy: boolean;
  onSave: () => void;
  onCritique: () => void;
  /** continue without a review */
  onSkip: () => void;
}) {
  const redact = useRedact();
  const money = useMoney();
  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center justify-between">
        <span className="text-meta text-muted-foreground">Trade beendet</span>
        <span className="text-meta text-muted-foreground">
          {last.error ? "" : last.id ? "gespeichert" : "speichert…"}
        </span>
      </div>
      <div className="flex items-baseline justify-between">
        <span
          className={cn(
            "font-mono text-figure tabular-nums",
            last.pnl > 0 ? "text-profit" : last.pnl < 0 ? "text-loss-text" : "",
          )}
        >
          {money(last.pnl)}
        </span>
        <span className="font-mono text-body tabular-nums text-muted-foreground">
          {last.r >= 0 ? "+" : ""}
          {last.r.toFixed(2)}R ·{" "}
          {last.input.exitReason === "stop"
            ? "Stop"
            : last.input.exitReason === "target"
              ? "Ziel"
              : "Manuell"}
        </span>
      </div>
      {last.input.exits && (
        <ul className="divide-y rounded-lg border text-meta">
          {last.input.exits.map((x, i) => {
            const move =
              (last.input.direction === "LONG"
                ? x.price - last.input.entry
                : last.input.entry - x.price) *
              spec.pointValue *
              x.qty;
            return (
              <li key={i} className="flex items-center gap-2 px-3 py-1.5">
                <span className="w-14 font-semibold">
                  {x.reason.startsWith("tp")
                    ? x.reason.toUpperCase()
                    : x.reason === "stop"
                      ? "Stop"
                      : "Manuell"}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {fmtPx(x.price)} · {x.qty}×
                </span>
                <span
                  className={cn(
                    "ml-auto font-mono tabular-nums",
                    move >= 0 ? "text-profit" : "text-loss-text",
                  )}
                >
                  {money(move)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {last.error && <p className="text-meta text-loss-text">{last.error}</p>}
      {last.id && (
        <>
          <select
            aria-label="Setup / Playbook"
            value={review.playbookId}
            onChange={(e) => setReview({ ...review, playbookId: e.target.value })}
            className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-meta"
          >
            <option value="">Setup / Playbook wählen…</option>
            {playbooks.map((pb) => (
              <option key={pb.id} value={pb.id}>
                {pb.name}
              </option>
            ))}
          </select>
          <Textarea
            value={review.mistakes}
            onChange={(e) => setReview({ ...review, mistakes: e.target.value })}
            rows={2}
            placeholder="Fehler"
            aria-label="Fehler"
            className="text-meta"
          />
          <Textarea
            value={review.learnings}
            onChange={(e) => setReview({ ...review, learnings: e.target.value })}
            rows={2}
            placeholder="Lernpunkt"
            aria-label="Lernpunkt"
            className="text-meta"
          />
          <Textarea
            value={review.thoughts}
            onChange={(e) => setReview({ ...review, thoughts: e.target.value })}
            rows={2}
            placeholder="Gedanken: Warum hast du den Trade genommen?"
            aria-label="Gedanken: Warum hast du den Trade genommen?"
            className="text-meta"
          />
          <div className="flex flex-wrap items-center gap-1 text-meta">
            <span className="text-muted-foreground">Plan:</span>
            {([true, false] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={review.followedPlan === v}
                onClick={() =>
                  setReview({
                    ...review,
                    followedPlan: review.followedPlan === v ? null : v,
                  })
                }
                className={cn(
                  "min-h-6 rounded border px-1.5 py-0.5 hover:bg-accent",
                  review.followedPlan === v &&
                    "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground",
                )}
              >
                {v ? "befolgt" : "gebrochen"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1 text-meta">
            {EMOTIONS.map((e) => (
              <button
                key={e}
                type="button"
                aria-pressed={review.emotion === e}
                onClick={() => setReview({ ...review, emotion: review.emotion === e ? null : e })}
                className={cn(
                  "min-h-6 rounded border px-1.5 py-0.5 hover:bg-accent",
                  review.emotion === e &&
                    "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground",
                )}
              >
                {EMOTION_LABELS[e] ?? e}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="flex-1" onClick={onSave}>
              Review speichern
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              disabled={critiqueBusy}
              onClick={onCritique}
            >
              {critiqueBusy ? "Mentor denkt…" : "Mentor-Kritik"}
            </Button>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="min-h-6 w-full text-center text-meta text-muted-foreground hover:text-foreground"
          >
            Ohne Review weiter
          </button>
          {critique && (
            <div className="space-y-1 rounded-md bg-muted p-2 text-meta">
              <p className="whitespace-pre-wrap leading-relaxed">{redact(critique.text)}</p>
              {critique.sources.length > 0 && (
                <p className="text-meta text-muted-foreground">
                  Wissensbasis: {critique.sources.map((s) => s.title).join(" · ")}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A resting limit / stop order: size, stop and the take-profit ladder until it fills. */
export function PendingOrderPanel({
  o,
  spec,
  maxQty,
  sizeErr,
  onSize,
  onStop,
  ladder,
  onCancel,
}: {
  o: Pending;
  spec: ContractSpec;
  /** largest affordable size at the order price */
  maxQty: number;
  sizeErr: string;
  onSize: (value: string) => void;
  /** typed stop, the alternative to dragging the stop line (A11Y-48) */
  onStop: (value: string) => void;
  /** the take-profit ladder editor (owned by the trainer: it edits the chart lines) */
  ladder: ReactNode;
  onCancel: () => void;
}) {
  const money = useMoney();
  return (
    <div className="space-y-3 px-3 pb-3">
      <PanelCard>
        <div className="flex items-center justify-between">
          <Badge tone={o.dir === "LONG" ? "profit" : "loss"}>
            {o.dir === "LONG" ? (
              <ArrowUp aria-hidden="true" className="mr-1 inline size-3" />
            ) : (
              <ArrowDown aria-hidden="true" className="mr-1 inline size-3" />
            )}
            {orderLabel(o.dir, o.type)}
          </Badge>
          <span className="text-meta text-muted-foreground">wartet auf Ausführung</span>
        </div>
        <Row label="Preis" value={fmtPx(o.price)} />
        <Field
          label={spec.unit}
          hint={`max ${maxQty} · ${o.autoSize ? "auto aus Risiko %" : "manuell"}`}
        >
          <div className="flex gap-1.5">
            <Input
              key={`q${o.contracts}${sizeErr}`}
              defaultValue={String(o.contracts)}
              onBlur={(e) => onSize(e.target.value)}
              inputMode={spec.step < 1 ? "decimal" : "numeric"}
              className="h-8 font-mono text-body"
            />
            {!o.autoSize && (
              <Button size="sm" variant="outline" onClick={() => onSize("")}>
                auto
              </Button>
            )}
          </div>
          {sizeErr && <p className="mt-1 text-meta leading-snug text-loss-text">{sizeErr}</p>}
        </Field>
        <Field label="Stop-Loss">
          <Input
            key={`sl${o.sl}`}
            defaultValue={fmtPx(o.sl)}
            onBlur={(e) => onStop(e.target.value)}
            inputMode="decimal"
            className="h-8 font-mono text-body"
          />
        </Field>
        {ladder}
        <Row
          label="Risiko"
          value={money(-Math.abs(o.price - o.sl) * spec.pointValue * o.contracts)}
        />
      </PanelCard>
      <p className="text-meta text-muted-foreground">
        SL/TP lassen sich im Chart ziehen. Vorspulen, bis die Order ausgelöst wird.
      </p>
      <Button variant="outline" className="w-full" onClick={onCancel}>
        <X /> Order stornieren
      </Button>
    </div>
  );
}

/** The open position: live result, stop, take-profit ladder and the close buttons. */
export function OpenPositionPanel({
  p,
  contract,
  openUsd,
  openR,
  mfe,
  mae,
  onStop,
  ladder,
  onBreakEven,
  onWiden,
  onCloseNow,
}: {
  p: Pos;
  contract: string;
  openUsd: number;
  openR: number;
  /** best / worst excursion so far, in points */
  mfe: number;
  mae: number;
  onStop: (value: string) => void;
  ladder: ReactNode;
  onBreakEven: () => void;
  onWiden: (delta: 1 | -1) => void;
  onCloseNow: () => void;
}) {
  const money = useMoney();
  return (
    <div className="space-y-3 px-3 pb-3">
      <PanelCard>
        <div className="flex items-center justify-between">
          <Badge tone={p.dir === "LONG" ? "profit" : "loss"}>
            {p.dir === "LONG" ? (
              <>
                <ArrowUp aria-hidden="true" className="mr-1 inline size-3" />
                Long
              </>
            ) : (
              <>
                <ArrowDown aria-hidden="true" className="mr-1 inline size-3" />
                Short
              </>
            )}{" "}
            {p.contracts}× {contract}
          </Badge>
          <span className="font-mono text-meta text-muted-foreground">@ {fmtPx(p.entry)}</span>
        </div>
        <div className="flex items-baseline justify-between pt-1">
          <span
            className={cn(
              "font-mono text-figure-sm tabular-nums",
              openUsd > 0 ? "text-profit" : openUsd < 0 ? "text-loss-text" : "",
            )}
          >
            {money(openUsd)}
          </span>
          <span
            className={cn(
              "font-mono text-body tabular-nums",
              openR > 0 ? "text-profit" : openR < 0 ? "text-loss-text" : "text-muted-foreground",
            )}
          >
            {openR >= 0 ? "+" : ""}
            {openR.toFixed(2)}R
          </span>
        </div>
        <Row
          label="MFE / MAE"
          value={`${(mfe / Math.abs(p.entry - p.stop0 || 1)).toFixed(2)}R / ${(mae / Math.abs(p.entry - p.stop0 || 1)).toFixed(2)}R`}
        />
      </PanelCard>
      <Field label="Stop-Loss">
        <Input
          key={`sl${p.sl}`}
          defaultValue={fmtPx(p.sl)}
          onBlur={(e) => onStop(e.target.value)}
          inputMode="decimal"
          className="h-8 font-mono text-body"
        />
      </Field>
      {ladder}
      <div className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" className="flex-1" onClick={onBreakEven}>
          Stop auf Break-even
        </Button>
        <Button variant="outline" size="sm" onClick={() => onWiden(-1)} aria-label="Box schmaler">
          Box schmaler
        </Button>
        <Button variant="outline" size="sm" onClick={() => onWiden(1)} aria-label="Box breiter">
          Box breiter
        </Button>
      </div>
      <Button variant="secondary" className="w-full" onClick={onCloseNow}>
        Jetzt zum Marktpreis schließen
      </Button>
    </div>
  );
}
