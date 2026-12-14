"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NO_WYCKOFF, STATE_ASSETS, STATE_LISTS } from "@/lib/market-rules";
import { invalidationSteps, parseLevel, positionLabel } from "@/lib/outlook-structure";
import { useAutosave } from "@/lib/use-autosave";
import { StateChips } from "./market-rule-hints";

export interface OutlookStructure {
  id: string;
  bigHigh: number | null;
  bigLow: number | null;
  innerHigh: number | null;
  innerLow: number | null;
  read: string[];
  validUntil: string;
  invalidation: string[];
  entryZone: string;
  state: string;
  keyLevel: number | null;
  wyckoffPhase: string;
  backInsideRange: boolean;
}

const show = (n: number | null) => (n === null ? "" : String(n));

/** A number field that saves while it holds a valid number (or is emptied). */
function Level({
  label,
  value,
  onSave,
}: {
  label: string;
  value: number | null;
  onSave: (n: number | null) => void;
}) {
  const [text, setText] = useState(show(value));
  const invalid = parseLevel(text) === undefined;
  return (
    <label className="grid gap-1 text-meta text-muted-foreground">
      {label}
      <Input
        inputMode="decimal"
        value={text}
        placeholder="optional"
        aria-invalid={invalid}
        className="w-32"
        onChange={(e) => {
          setText(e.target.value);
          const n = parseLevel(e.target.value);
          if (n !== undefined) onSave(n);
        }}
      />
    </label>
  );
}

/**
 * The fixed frame of an outlook (WB-25): big and inner range, the current read, until when the
 * picture is valid, the scenario that ends it, the zone to look for entries, and the market
 * state (WB-33 to WB-35) and Wyckoff phase (WB-42). Text structure, no forecast. Remount it per
 * outlook (`key`), it keeps typed text in its own state.
 */
export function OutlookAssetCard({
  asset,
  outlook,
  onSaved,
}: {
  asset: string;
  outlook: OutlookStructure;
  onSaved?: () => void;
}) {
  const { save, status } = useAutosave("/api/outlooks", "PUT", onSaved);
  const put = (fields: Record<string, unknown>) => save({ id: outlook.id, ...fields });
  const [ranges, setRanges] = useState({
    bigHigh: outlook.bigHigh,
    bigLow: outlook.bigLow,
    innerHigh: outlook.innerHigh,
    innerLow: outlook.innerLow,
  });
  const setRange = (key: keyof typeof ranges, n: number | null) => {
    setRanges((r) => ({ ...r, [key]: n }));
    put({ [key]: n });
  };
  const [price, setPrice] = useState("");
  const position = positionLabel(parseLevel(price) ?? null, ranges);
  const [readText, setReadText] = useState(outlook.read.join("\n"));
  const [validUntil, setValidUntil] = useState(outlook.validUntil);
  const [steps, setSteps] = useState(invalidationSteps(outlook.invalidation));
  const [zone, setZone] = useState(outlook.entryZone);
  const [state, setState] = useState(outlook.state);
  const [wyckoff, setWyckoff] = useState(outlook.wyckoffPhase);
  const [back, setBack] = useState(outlook.backInsideRange);
  const hasState = (STATE_ASSETS as readonly string[]).includes(asset);
  const hasWyckoff = !NO_WYCKOFF.includes(asset);
  const saveSteps = (next: string[]) => {
    setSteps(next);
    put({ invalidation: next });
  };

  return (
    <section aria-label="Outlook frame" className="space-y-4 rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body font-semibold">Outlook frame</h3>
        <span aria-live="polite" className="text-meta text-muted-foreground">
          {status}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-3">
          <Level
            label="Big range high"
            value={ranges.bigHigh}
            onSave={(n) => setRange("bigHigh", n)}
          />
          <Level
            label="Big range low"
            value={ranges.bigLow}
            onSave={(n) => setRange("bigLow", n)}
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Level
            label="Inner range high"
            value={ranges.innerHigh}
            onSave={(n) => setRange("innerHigh", n)}
          />
          <Level
            label="Inner range low"
            value={ranges.innerLow}
            onSave={(n) => setRange("innerLow", n)}
          />
          <label className="grid gap-1 text-meta text-muted-foreground">
            Price (for the %, not saved)
            <Input
              inputMode="decimal"
              className="w-32"
              placeholder="optional"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
        </div>
        {position && <p className="text-body">{position}</p>}
      </div>

      <label className="grid gap-1 text-meta text-muted-foreground">
        Current read (one sentence per line)
        <Textarea
          rows={3}
          value={readText}
          placeholder="e.g. lower highs since the range start; supply above"
          onChange={(e) => {
            setReadText(e.target.value);
            put({ read: e.target.value.split("\n") });
          }}
        />
      </label>

      <label className="grid gap-1 text-meta text-muted-foreground">
        Valid until invalidated
        <Input
          value={validUntil}
          maxLength={400}
          placeholder="One sentence, e.g. close above the swing high"
          onChange={(e) => {
            setValidUntil(e.target.value);
            put({ validUntil: e.target.value });
          }}
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-meta text-muted-foreground">Invalidation scenario (in order)</span>
        {steps.map((step, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-5 text-meta tabular-nums text-muted-foreground">{i + 1}.</span>
            <Input
              aria-label={`Invalidation step ${i + 1}`}
              value={step}
              maxLength={400}
              onChange={(e) => saveSteps(steps.map((s, j) => (j === i ? e.target.value : s)))}
            />
            {i > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove step ${i + 1}`}
                onClick={() => saveSteps(steps.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            )}
          </div>
        ))}
        {steps.length < 20 && (
          <Button type="button" size="sm" variant="ghost" onClick={() => saveSteps([...steps, ""])}>
            <Plus /> Add step
          </Button>
        )}
      </div>

      <label className="grid gap-1 text-meta text-muted-foreground">
        Zone to look for entries
        <Input
          value={zone}
          maxLength={1000}
          placeholder="Where you want to find entries"
          onChange={(e) => {
            setZone(e.target.value);
            put({ entryZone: e.target.value });
          }}
        />
      </label>

      {hasState && (
        <div className="space-y-2">
          <span className="text-meta text-muted-foreground">State</span>
          <StateChips
            label={`${asset} state`}
            options={STATE_LISTS[asset] ?? []}
            value={state}
            onChange={(next) => {
              setState(next);
              put({ state: next });
            }}
          />
          <Level label="Key level" value={outlook.keyLevel} onSave={(n) => put({ keyLevel: n })} />
          <p className="text-meta text-muted-foreground">
            You set the state and the level; the app knows no price. Market rules you approved use
            the state.
          </p>
        </div>
      )}

      {hasWyckoff && (
        <div className="space-y-2">
          <span className="text-meta text-muted-foreground">Wyckoff phase (1D/3D)</span>
          <StateChips
            label="Wyckoff phase"
            options={STATE_LISTS.WYCKOFF ?? []}
            value={wyckoff}
            onChange={(next) => {
              setWyckoff(next);
              put({ wyckoffPhase: next });
            }}
          />
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={back}
              onChange={(e) => {
                setBack(e.target.checked);
                put({ backInsideRange: e.target.checked });
              }}
            />
            Back inside previous HTF range (1D/3D)
          </label>
          {back && (
            <p className="text-meta text-muted-foreground">
              Resistance cluster: .236 Fib + Previous Range High + Previous Range POC.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
