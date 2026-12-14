"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { Textarea } from "@/components/ui/textarea";
import { HelpHint } from "@/components/ui/tooltip";
import { assetFor, OTHER_KEY, periodKey, type Horizon } from "@/lib/outlook-assets";
import type { PlanStep, PlanTarget } from "@/lib/plan-lists";
import {
  alertsHint,
  confluenceCount,
  confluenceHints,
  coreLenses,
  cvdHint,
  CVD_READS,
  EXTRA_LENSES,
  EXTENSION_LEVELS,
  extensionPrice,
  focusHint,
  INTRADAY_TEMPLATE,
  LEVEL_LABELS,
  levelText,
  limitIntoMarkdown,
  minRrHint,
  noExitTrigger,
  NOTE_PLACEHOLDER,
  ORDER_TYPES,
  rangeCheck,
  reactionsFromRulebook,
  REACTION_KEYS,
  REACTION_MAX,
  REACTION_PROMPT,
  RESISTANCE_CLUSTER,
  shareHint,
  sortLevels,
  targetR,
  WHY_MAX,
  whyHint,
  type Confluence,
  type PlanLevel,
  type Reactions,
} from "@/lib/plan-validator";
import { minRrFor } from "@/lib/trade-gates";
import type { Scenario } from "@/lib/trade-plan";
import { useRulebook } from "@/lib/use-rulebook";
import { cn, parseDecimal } from "@/lib/utils";
import { useMarketRules } from "./market-rule-hints";
import { NumInput } from "./targets-editor";
import type { Playbook, TradePlan } from "./types";

const FIELD = "h-9 w-full rounded-md border bg-background px-2 text-body";
const WARN = "text-meta text-warn-text";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-meta text-muted-foreground">
      {label}
      {children}
    </label>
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

/** The Wyckoff phase and "back inside the old range" flag the outlook holds for a symbol. */
function useAssetState(symbol: string) {
  const { data } = useMarketRules();
  const key = assetFor(symbol);
  return { phase: data?.wyckoff[key]?.phase, backInside: data?.wyckoff[key]?.backInside ?? false };
}

// ---------- WB-07 ----------

/** What "Finish plan" is still missing; shown after a failed attempt. */
export function FinishNotice({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <p role="alert" className="text-body text-danger-text">
      To finish the plan, fill in: {problems.join("; ")}.
    </p>
  );
}

/** One line, at most 160 characters. Older long texts stay as they are, with a hint. */
export function WhyField({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}) {
  const hint = whyHint(value);
  return (
    <div className="space-y-1.5">
      <Textarea
        aria-label="Why this trade, in one sentence"
        aria-invalid={invalid || undefined}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Sweep of the Asia low into .618 with CVD higher low, long to the daily FVG."
        className="min-h-9 resize-none field-sizing-content"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta">
        <span className={hint ? "text-warn-text" : undefined}>
          {hint}
          {hint && value.length > WHY_MAX && (
            <span className="text-muted-foreground"> (older long texts stay as written)</span>
          )}
        </span>
        <span
          className={cn(
            "font-mono tabular-nums",
            value.length > WHY_MAX ? "text-warn-text" : "text-muted-foreground",
          )}
        >
          {value.length}/{WHY_MAX}
        </span>
      </div>
    </div>
  );
}

export function ContextField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label="Context (optional, one point per line)">
      <Textarea
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={"HTF trend and range\nWhere price is in it\nWhat the day or week brings"}
      />
    </Field>
  );
}

export function TriggerField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Field label="Trigger: what has to happen before I enter">
        <Input
          value={value}
          maxLength={1000}
          onChange={(e) => onChange(e.target.value)}
          placeholder="5m closes back above the swept low"
        />
      </Field>
      {!value.trim() && (
        <p className="text-meta text-muted-foreground">
          No trigger written: you will decide in the moment.
        </p>
      )}
    </div>
  );
}

// ---------- B-130 scenarios ----------

/** Name and the "No reclaim, no trade" tick under one scenario row. */
export function ScenarioGate({
  scenario,
  gap,
  onChange,
}: {
  scenario: Scenario;
  /** A PO3 / SFP scenario without the tick. */
  gap: boolean;
  onChange: (change: Partial<Scenario>) => void;
}) {
  return (
    <div className="ml-7 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta">
      {scenario.label && <span className="font-semibold">{scenario.label}</span>}
      <label className="flex items-center gap-2 text-muted-foreground">
        <Checkbox
          checked={scenario.reclaim_required === true}
          onCheckedChange={(v) => onChange({ reclaim_required: v === true ? true : undefined })}
        />
        No reclaim, no trade
      </label>
      {gap && <span className="text-warn-text">A PO3 / SFP scenario needs this tick.</span>}
    </div>
  );
}

export function ScenarioTemplateButton({
  scenarios,
  onChange,
}: {
  scenarios: Scenario[];
  onChange: (next: Scenario[]) => void;
}) {
  const loaded = INTRADAY_TEMPLATE.every((t) => scenarios.some((s) => s.label === t.label));
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={loaded}
      onClick={() => onChange([...scenarios, ...INTRADAY_TEMPLATE.map((t) => ({ ...t }))])}
    >
      Load 3-Scenario Intraday Template
    </Button>
  );
}

// ---------- WB-13 order ----------

export function OrderFields({
  symbol,
  direction,
  orderType,
  activation,
  alertsSet,
  onChange,
}: {
  symbol: string;
  direction: "long" | "short";
  orderType: string;
  activation: string;
  alertsSet: boolean;
  onChange: (change: { orderType?: string; activation?: string; alertsSet?: boolean }) => void;
}) {
  const { phase } = useAssetState(symbol);
  const warning = limitIntoMarkdown({ orderType, direction, phase });
  return (
    <div className="mt-3 space-y-2">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
        <Field label="Order type">
          <OptionSelect
            aria-label="Order type"
            className="h-9 w-full"
            value={orderType}
            onValueChange={(v) => onChange({ orderType: v })}
          >
            <option value="">Not set</option>
            {ORDER_TYPES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </OptionSelect>
        </Field>
        <Field label="Activation condition">
          <Input
            value={activation}
            maxLength={500}
            onChange={(e) => onChange({ activation: e.target.value })}
            placeholder="active only after the SFP at the weekly low"
          />
        </Field>
        <label className="flex h-9 items-center gap-2 text-body">
          <Checkbox
            checked={alertsSet}
            onCheckedChange={(v) => onChange({ alertsSet: v === true })}
          />
          Alerts set
        </label>
      </div>
      {warning && (
        <p role="status" className={WARN}>
          {warning}
        </p>
      )}
    </div>
  );
}

// ---------- WB-09 targets ----------

/** Fill targets from a swing, the minimum R:R hint and the share total. */
export function TargetTools({
  targets,
  onChange,
  direction,
  symbol,
  accountId,
  entry,
  stop,
}: {
  targets: PlanTarget[];
  onChange: (targets: PlanTarget[]) => void;
  direction: "long" | "short";
  symbol: string;
  accountId: string | null;
  entry: number | null;
  stop: number | null;
}) {
  const { data } = useRulebook(accountId);
  const [open, setOpen] = useState(false);
  const [p0, setP0] = useState<number | undefined>();
  const [p1, setP1] = useState<number | undefined>();
  const [picked, setPicked] = useState<number[]>([]);
  const [skipped, setSkipped] = useState(0);

  const first = targets[0]?.price;
  const rr =
    entry !== null && stop !== null && first !== undefined ? targetR(entry, stop, first) : null;
  const minRr = data ? minRrFor(data.rulebook, symbol) : null;
  const hints = [minRrHint(rr, minRr), shareHint(targets)].filter((h): h is string => h !== null);

  const sign = direction === "long" ? 1 : -1;
  const fill = () => {
    if (p0 === undefined || p1 === undefined) return;
    const have = new Set(targets.map((t) => t.price));
    const added: PlanTarget[] = [];
    let wrongSide = 0;
    for (const level of picked) {
      const price = extensionPrice(p0, p1, level);
      if (entry !== null && (price - entry) * sign <= 0) wrongSide++;
      else if (!have.has(price)) added.push({ price, note: `${level} of the swing` });
    }
    setSkipped(wrongSide);
    if (added.length) onChange([...targets, ...added]);
  };

  return (
    <div className="mt-2 space-y-2">
      {hints.map((h) => (
        <p key={h} role="status" className={WARN}>
          {h}
          {h.startsWith("R:R") && (
            <>
              {" "}
              <Link href="/rules" className="text-link underline-offset-4 hover:underline">
                Rules
              </Link>
            </>
          )}
        </p>
      ))}
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Fill from swing"}
      </Button>
      {open && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Swing point 0">
              <NumInput aria-label="Swing point 0" value={p0} onChange={setP0} />
            </Field>
            <Field label="Swing point 1">
              <NumInput aria-label="Swing point 1" value={p1} onChange={setP1} />
            </Field>
          </div>
          <p className="text-meta text-muted-foreground">
            Short: point 0 is the displaced pivot low, point 1 the high of the impulse. Long the
            other way round.
          </p>
          <div role="group" aria-label="Extension levels" className="flex flex-wrap gap-1.5">
            {EXTENSION_LEVELS.map((level) => (
              <Chip
                key={level}
                active={picked.includes(level)}
                onClick={() =>
                  setPicked(
                    picked.includes(level) ? picked.filter((l) => l !== level) : [...picked, level],
                  )
                }
              >
                {level}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              size="sm"
              disabled={p0 === undefined || p1 === undefined || picked.length === 0}
              onClick={fill}
            >
              <Plus /> Add as targets
            </Button>
            {skipped > 0 && (
              <span className="text-meta text-warn-text">
                {skipped} on the wrong side of the entry, left out.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- WB-10 / B-100 confluences ----------

export function ConfluenceBlock({
  items,
  horizon,
  onChange,
}: {
  items: Confluence[];
  horizon: Horizon;
  onChange: (items: Confluence[]) => void;
}) {
  const picked = items.flatMap((c) => (typeof c === "string" ? [] : [c]));
  const legacy = items.flatMap((c) => (typeof c === "string" ? [c] : []));
  const has = (cat: string) => picked.some((c) => c.cat === cat);
  const toggle = (cat: string) =>
    onChange(
      has(cat) ? items.filter((c) => typeof c === "string" || c.cat !== cat) : [...items, { cat }],
    );
  const setNote = (cat: string, note: string) =>
    onChange(items.map((c) => (typeof c !== "string" && c.cat === cat ? { ...c, note } : c)));
  const n = confluenceCount(items);
  const hints = confluenceHints(items, horizon);
  const group = (title: string, lenses: { cat: string; label: string }[]) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 w-20 text-meta text-muted-foreground">{title}</span>
      {lenses.map((l) => (
        <Chip key={l.cat} active={has(l.cat)} onClick={() => toggle(l.cat)}>
          {l.label}
        </Chip>
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-meta text-muted-foreground">
        Lenses for context, not green lights. Stack independent factors.
      </p>
      {group("Core lenses", coreLenses(horizon))}
      {group("Extras", EXTRA_LENSES)}
      {picked.length > 0 && (
        <ul className="space-y-1.5">
          {picked.map((c) => (
            <li key={c.cat} className="grid gap-2 sm:grid-cols-[9rem_1fr] sm:items-center">
              <span className="text-body font-semibold">{c.cat}</span>
              <Input
                aria-label={`${c.cat} note`}
                value={c.note ?? ""}
                maxLength={300}
                placeholder={NOTE_PLACEHOLDER[c.cat] ?? "Note (optional)"}
                onChange={(e) => setNote(c.cat, e.target.value)}
              />
            </li>
          ))}
        </ul>
      )}
      {legacy.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-meta text-muted-foreground">Older notes</span>
          {legacy.map((text) => (
            <span
              key={text}
              className="inline-flex items-center gap-0.5 rounded-md border bg-muted py-0.5 pl-2 pr-0.5 text-meta"
            >
              {text}
              <button
                type="button"
                aria-label={`Remove ${text}`}
                className="-my-0.5 inline-flex size-6 items-center justify-center rounded hover:bg-accent"
                onClick={() => onChange(items.filter((c) => c !== text))}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="space-y-0.5">
        {n > 0 && (
          <p className="text-body font-semibold">
            {n} {n === 1 ? "confluence" : "confluences"} stacked
          </p>
        )}
        {hints.map((h) => (
          <p key={h} role="status" className={WARN}>
            {h}
          </p>
        ))}
      </div>
    </div>
  );
}

// ---------- WB-14 CVD ----------

export function CvdField({
  value,
  direction,
  onChange,
}: {
  value: string;
  direction: "long" | "short";
  onChange: (value: string) => void;
}) {
  const hint = cvdHint(direction, value);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 flex items-center text-meta text-muted-foreground">
          CVD read (optional)
          <HelpHint heading="Price against CVD">
            <ul className="space-y-1">
              {CVD_READS.map((c) => (
                <li key={c.value}>
                  <span className="font-semibold text-popover-foreground">{c.label}:</span>{" "}
                  {c.means}
                </li>
              ))}
              <li>Look at it before every entry. The journal does not calculate CVD.</li>
            </ul>
          </HelpHint>
        </span>
        <Chip active={value === ""} onClick={() => onChange("")}>
          None
        </Chip>
        {CVD_READS.map((c) => (
          <Chip
            key={c.value}
            active={value === c.value}
            onClick={() => onChange(value === c.value ? "" : c.value)}
          >
            {c.label}
          </Chip>
        ))}
      </div>
      {hint && (
        <p role="status" className={WARN}>
          {hint}
        </p>
      )}
    </div>
  );
}

// ---------- WB-10 levels ----------

export function LevelsBlock({
  levels,
  entry,
  stop,
  backInside,
  onChange,
}: {
  levels: PlanLevel[];
  entry: number | null;
  stop: number | null;
  /** The outlook says price fell back inside the previous range (WB-42). */
  backInside: boolean;
  onChange: (levels: PlanLevel[]) => void;
}) {
  const update = (i: number, change: Partial<PlanLevel>) =>
    onChange(levels.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const sorted = useMemo(
    () => (entry === null ? [] : sortLevels(levels, entry, stop)),
    [levels, entry, stop],
  );
  const zones = levels.some((l) => l.priceTo !== undefined);
  return (
    <div className="space-y-2">
      <datalist id="plan-level-labels">
        {LEVEL_LABELS.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {levels.length === 0 && (
        <p className="text-body text-muted-foreground">
          Optional: PDL, PML, POC, the .618 and the like, with a price or a zone.
        </p>
      )}
      {levels.map((l, i) => (
        <div
          key={i}
          className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_1fr_2fr_auto] sm:items-center"
        >
          <input
            aria-label={`Level ${i + 1} label`}
            list="plan-level-labels"
            placeholder="Label"
            value={l.label}
            maxLength={40}
            onChange={(e) => update(i, { label: e.target.value })}
            className={FIELD}
          />
          <NumInput
            aria-label={`Level ${i + 1} price`}
            placeholder="Price"
            value={l.price}
            onChange={(price) => update(i, { price })}
          />
          <NumInput
            aria-label={`Level ${i + 1} to`}
            placeholder="to (zone)"
            value={l.priceTo}
            onChange={(priceTo) => update(i, { priceTo })}
          />
          <input
            aria-label={`Level ${i + 1} note`}
            placeholder="Note"
            value={l.note ?? ""}
            maxLength={300}
            onChange={(e) => update(i, { note: e.target.value })}
            className={FIELD}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`Remove level ${i + 1}`}
            onClick={() => onChange(levels.filter((_, j) => j !== i))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      {zones && (
        <p className="text-meta text-muted-foreground">
          Levels are areas, not lines (032 p. 3): price works inside the zone.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onChange([...levels, { label: "" }])}
        >
          <Plus /> Add level
        </Button>
        {backInside && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange([
                ...levels,
                ...RESISTANCE_CLUSTER.filter((label) => !levels.some((l) => l.label === label)).map(
                  (label) => ({ label }),
                ),
              ])
            }
          >
            Add resistance cluster
          </Button>
        )}
      </div>
      {backInside && (
        <p className="text-meta text-muted-foreground">
          Price is back inside the previous range: mark .236 + previous range high + previous range
          POC as the short rejection or long take-profit zone.
        </p>
      )}
      {sorted.length > 1 && (
        <p className="text-meta text-muted-foreground">
          Nearest to the entry:{" "}
          {sorted
            .slice(0, 4)
            .map((l) => `${l.label || "Level"} ${levelText(l)}`)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}

// ---------- WB-08 range ----------

export function RangeBlock({
  symbol,
  direction,
  horizon,
  plannedAt,
  accountId,
  entry,
  high,
  low,
  tf,
  onChange,
}: {
  symbol: string;
  direction: "long" | "short";
  horizon: Horizon;
  plannedAt: string;
  accountId: string | null;
  entry: number | null;
  high: string;
  low: string;
  tf: string;
  onChange: (change: { rangeHigh?: string; rangeLow?: string; rangeTf?: string }) => void;
}) {
  const { data } = useRulebook(accountId);
  const [error, setError] = useState("");
  const asset = assetFor(symbol);
  const num = (v: string) => {
    if (!v.trim()) return null;
    const n = parseDecimal(v);
    return Number.isFinite(n) ? n : null;
  };
  const check = rangeCheck({
    direction,
    entry,
    high: num(high),
    low: num(low),
    eqBand: data?.rulebook.eqBand ?? [0.45, 0.55],
  });

  async function useOutlook() {
    setError("");
    try {
      const period = periodKey(horizon, new Date(plannedAt));
      const res = await fetch(
        `/api/outlooks?asset=${encodeURIComponent(asset)}&horizon=${horizon}&period=${period}`,
      );
      const body = (await res.json()) as {
        outlook?: Record<string, number | null>;
        error?: string;
      };
      if (!res.ok || !body.outlook) throw new Error(body.error ?? "Could not load the outlook.");
      const o = body.outlook;
      const [h, l] =
        o.innerHigh != null && o.innerLow != null
          ? [o.innerHigh, o.innerLow]
          : [o.bigHigh, o.bigLow];
      if (h == null || l == null) {
        setError("The outlook has no range yet.");
        return;
      }
      onChange({ rangeHigh: String(h), rangeLow: String(l) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the outlook.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_6rem_auto] sm:items-end">
        <Field label="Range high">
          <Input
            inputMode="decimal"
            className="font-mono tabular-nums"
            value={high}
            onChange={(e) => onChange({ rangeHigh: e.target.value })}
          />
        </Field>
        <Field label="Range low">
          <Input
            inputMode="decimal"
            className="font-mono tabular-nums"
            value={low}
            onChange={(e) => onChange({ rangeLow: e.target.value })}
          />
        </Field>
        <Field label="Range TF">
          <Input
            value={tf}
            maxLength={20}
            onChange={(e) => onChange({ rangeTf: e.target.value })}
          />
        </Field>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={asset === OTHER_KEY}
          onClick={() => void useOutlook()}
        >
          Use outlook range
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-meta text-danger-text">
          {error}
        </p>
      )}
      {check && (
        <div className="space-y-0.5">
          <p className="font-mono text-body tabular-nums">{check.label}</p>
          {check.notes.map((n) => (
            <p
              key={n.text}
              role={n.tone === "warn" ? "status" : undefined}
              className={n.tone === "warn" ? WARN : "text-meta text-muted-foreground"}
            >
              {n.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- WB-11 / WB-12 / B-102 ----------

export function ExitHint({ steps, management }: { steps: PlanStep[]; management: string }) {
  if (!noExitTrigger(steps, management)) return null;
  return (
    <p role="status" className={WARN}>
      No exit trigger written
    </p>
  );
}

export function MyHand({
  reactions,
  accountId,
  onChange,
}: {
  reactions: Reactions;
  accountId: string | null;
  onChange: (reactions: Reactions) => void;
}) {
  const { data } = useRulebook(accountId);
  const filled = data ? reactionsFromRulebook(data.rulebook.contingencies, reactions) : reactions;
  const canFill = JSON.stringify(filled) !== JSON.stringify(reactions);
  return (
    <div className="space-y-2">
      {REACTION_KEYS.map((key) => (
        <Field key={key} label={REACTION_PROMPT[key]}>
          <Input
            aria-label={REACTION_PROMPT[key]}
            value={reactions[key] ?? ""}
            maxLength={REACTION_MAX}
            onChange={(e) => onChange({ ...reactions, [key]: e.target.value })}
          />
        </Field>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canFill}
          onClick={() => onChange(filled)}
        >
          Fill from my rulebook
        </Button>
        {!canFill && (
          <span className="text-meta text-muted-foreground">
            Nothing to copy yet: write your answers under{" "}
            <Link href="/rules#WB-06" className="text-link underline-offset-4 hover:underline">
              If-then rules
            </Link>
            .
          </span>
        )}
      </div>
      <p className="text-meta text-muted-foreground">Never &lsquo;move the stop and hope&rsquo;.</p>
    </div>
  );
}

export function AfterField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label="What happened">
      <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

// ---------- B-102 focus setup ----------

export function FocusHint({
  playbooks,
  playbookId,
}: {
  playbooks: Playbook[];
  playbookId: string | null;
}) {
  const hint = focusHint(playbooks, playbookId);
  if (!hint) return null;
  return (
    <p role="status" className={cn("mt-2", WARN)}>
      {hint}
    </p>
  );
}

// ---------- the read-only sheet (cockpit) ----------

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-meta text-muted-foreground">{title}</h3>
      <div className="text-body">{children}</div>
    </div>
  );
}

/** The Stefan fields of a plan to read while trading; empty fields leave no trace. */
export function StefanSheet({ plan }: { plan: TradePlan }) {
  const { data } = useRulebook(plan.accountId);
  // read once per render of the sheet; a reload shows the next state
  const [now] = useState(() => Date.now());
  const late = alertsHint({
    readyAt: plan.readyAt,
    alertsSet: plan.alertsSet,
    status: plan.status,
    now,
  });
  const range = rangeCheck({
    direction: plan.direction,
    entry: plan.entry,
    high: plan.rangeHigh,
    low: plan.rangeLow,
    eqBand: data?.rulebook.eqBand ?? [0.45, 0.55],
  });
  const order = [
    ORDER_TYPES.find((o) => o.value === plan.orderType)?.label,
    plan.activation.trim(),
  ].filter(Boolean);
  const cvd = CVD_READS.find((c) => c.value === plan.cvdRead);
  const cvdWarn = cvdHint(plan.direction, plan.cvdRead);
  const lines = plan.context.split("\n").filter((l) => l.trim());
  const n = confluenceCount(plan.confluenceItems);
  const hand =
    plan.status === "executed" ? REACTION_KEYS.filter((k) => plan.reactions[k]?.trim()) : [];
  const empty =
    !lines.length &&
    !plan.trigger.trim() &&
    !order.length &&
    !range &&
    !plan.levels.length &&
    !cvd &&
    !hand.length &&
    !plan.whatHappened.trim() &&
    !late;
  if (empty) return null;
  return (
    <section className="grid gap-4 rounded-lg border bg-card p-4 lg:grid-cols-2">
      {lines.length > 0 && (
        <Row title="Context">
          <ul className="list-disc space-y-0.5 pl-5">
            {lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </Row>
      )}
      {plan.trigger.trim() && <Row title="Trigger">{plan.trigger}</Row>}
      {(order.length > 0 || late) && (
        <Row title="Order">
          {order.join(" · ")}
          {plan.alertsSet && <span className="text-muted-foreground"> · alerts set</span>}
          {late && (
            <p role="status" className={WARN}>
              No alerts set for more than an hour.
            </p>
          )}
        </Row>
      )}
      {range && (
        <Row title="Range location">
          <span className="font-mono tabular-nums">{range.label}</span>
          {range.notes.map((note) => (
            <p
              key={note.text}
              className={note.tone === "warn" ? WARN : "text-meta text-muted-foreground"}
            >
              {note.text}
            </p>
          ))}
        </Row>
      )}
      {plan.levels.length > 0 && (
        <Row title={`Levels${n > 0 ? ` · ${n} confluences` : ""}`}>
          <ul className="space-y-0.5 font-mono tabular-nums">
            {plan.levels.map((l, i) => (
              <li key={i}>
                <span className="font-sans">{l.label || "Level"}</span> {levelText(l)}
                {l.note && <span className="font-sans text-muted-foreground"> · {l.note}</span>}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {cvd && (
        <Row title="CVD read">
          {cvd.label}
          {cvdWarn && <p className={WARN}>{cvdWarn}</p>}
        </Row>
      )}
      {hand.length > 0 && (
        <Row title="My hand">
          <ul className="space-y-1">
            {hand.map((k) => (
              <li key={k}>
                <span className="text-muted-foreground">{REACTION_PROMPT[k]}</span>{" "}
                {plan.reactions[k]}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {plan.whatHappened.trim() && <Row title="What happened">{plan.whatHappened}</Row>}
    </section>
  );
}
