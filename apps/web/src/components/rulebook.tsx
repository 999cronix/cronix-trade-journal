"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  TIMEFRAME_CHIPS,
  evaluateRaise,
  fmtPct,
  lifeFitHint,
  lossSeries,
  openRiskSummary,
  stepUp,
  THRESHOLD_STREAK,
  type Rulebook as RulebookData,
  type RulebookStatus,
} from "@/lib/rulebook";
import { postJson } from "@/lib/use-api";
import { useRulebook } from "@/lib/use-rulebook";
import { cn } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";
import { MonetaryField, usePrivacy } from "@/components/privacy";

const NAV = [
  ["WB-01", "Risk cap"],
  ["WB-02", "Risk increase"],
  ["WB-03", "Drawdown line"],
  ["WB-04", "Open risk"],
  ["WB-05", "Size windows"],
  ["WB-06", "If-then rules"],
] as const;

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 space-y-4 rounded-lg border bg-card p-4">
      <h2 className="text-title font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Block({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-16 space-y-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-body font-semibold">
          <span className="mr-2 font-mono text-meta font-normal text-muted-foreground">{id}</span>
          {title}
        </h3>
        <p className="text-meta text-muted-foreground">{intro}</p>
      </div>
      {children}
    </div>
  );
}

const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-end gap-x-6 gap-y-3">{children}</div>
);

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-meta transition-colors hover:bg-accent",
        active && "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-body">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </label>
  );
}

/** A number box that lets you clear and retype; `nullable` fields turn empty into null. */
function NumField({
  label,
  value,
  onChange,
  nullable = false,
  step = "any",
  placeholder,
  sensitive = false,
}: {
  sensitive?: boolean;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  nullable?: boolean;
  step?: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => {
    const parsed = text.trim() === "" ? null : Number(text.replace(",", "."));
    if (parsed !== value) setText(value === null ? "" : String(value));
    // only an outside change should rewrite what is being typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label className="grid gap-1 text-meta text-muted-foreground">
      {label}
      <MonetaryField sensitive={sensitive}>
        <Input
          inputMode="decimal"
          step={step}
          value={text}
          placeholder={placeholder ?? (nullable ? "off" : "")}
          className="w-28 font-mono tabular-nums text-foreground"
          onChange={(e) => {
            setText(e.target.value);
            const v = e.target.value.trim();
            if (v === "") {
              if (nullable) onChange(null);
              return;
            }
            const n = Number(v.replace(",", "."));
            if (Number.isFinite(n)) onChange(n);
          }}
        />
      </MonetaryField>
    </label>
  );
}

/** The rulebook page: every standing rule in one place; other pages link to the anchors. */
export function Rulebook() {
  const redact = useRedact();
  const { data, refresh } = useRulebook(null);
  const [draft, setDraft] = useState<RulebookData | null>(null);
  const [error, setError] = useState("");
  const [raising, setRaising] = useState(false);

  useEffect(() => {
    if (data && !draft) setDraft(data.rulebook);
  }, [data, draft]);
  if (!data || !draft) return <p className="p-4 text-body text-muted-foreground">Loading…</p>;
  const { rulebook: stored, status } = data;
  const set = (change: Partial<RulebookData>) => {
    setDraft({ ...draft, ...change });
  };

  async function write(extra: { capReason?: string } = {}) {
    if (!draft) return false;
    try {
      const { riskCapHistory: _history, ...body } = draft;
      void _history;
      const res = await postJson<{ rulebook: RulebookData }>(
        "/api/rulebook",
        { ...body, ...extra },
        "PUT",
      );
      setDraft(res.rulebook);
      setError("");
      refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the rulebook.");
      return false;
    }
  }
  const save = () => (draft.maxRiskPct > stored.maxRiskPct ? setRaising(true) : void write());

  const series = lossSeries(draft);
  const hint = lifeFitHint(draft);
  const open = openRiskSummary(draft, status.positions, status.equity);
  const dirty = JSON.stringify(draft) !== JSON.stringify(stored);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-heading font-semibold">Rules</h1>
        <p className="max-w-[var(--read-max)] text-read text-muted-foreground">
          Your standing rules in one place. Other pages show a short label and link here. The values
          are proposals; change them to what you decided.
        </p>
        <nav aria-label="Rulebook sections" className="flex flex-wrap gap-1.5 pt-1">
          {NAV.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="rounded-md border px-2 py-1 text-meta text-link hover:bg-accent"
            >
              {label}
            </a>
          ))}
        </nav>
      </header>

      <Section title="Risk">
        <Block
          id="WB-01"
          title="Risk cap per trade"
          intro="The one number that decides how much one trade may cost."
        >
          <Row>
            <NumField
              label="Max risk per trade (%)"
              value={draft.maxRiskPct}
              step="0.1"
              onChange={(v) => v !== null && set({ maxRiskPct: v })}
            />
            <NumField
              label="Learning risk (%)"
              value={draft.learningRiskPct}
              step="0.1"
              onChange={(v) => v !== null && set({ learningRiskPct: v })}
            />
            <NumField
              label="Reduced risk (%)"
              value={draft.reducedRiskPct}
              step="0.1"
              onChange={(v) => v !== null && set({ reducedRiskPct: v })}
            />
            <NumField
              label="Event-day size factor"
              value={draft.eventDay.sizeFactor}
              step="0.1"
              onChange={(v) =>
                v !== null && set({ eventDay: { ...draft.eventDay, sizeFactor: v } })
              }
            />
          </Row>
          <Row>
            <Check
              label={`Learning phase (${fmtPct(draft.learningRiskPct)} cap)`}
              checked={draft.learning}
              onChange={(learning) => set({ learning })}
            />
            <Check
              label="Skip the announcement candle on event days"
              checked={draft.eventDay.noAnnouncementCandle}
              onChange={(noAnnouncementCandle) =>
                set({ eventDay: { ...draft.eventDay, noAnnouncementCandle } })
              }
            />
          </Row>
          <div className="flex items-center gap-2 text-meta text-muted-foreground">
            Mode
            <Chip active={draft.mode === "warn"} onClick={() => set({ mode: "warn" })}>
              Warn
            </Chip>
            <Chip active={draft.mode === "block"} onClick={() => set({ mode: "block" })}>
              Block, with override
            </Chip>
          </div>
          <p
            className={cn(
              "flex items-center gap-1.5 font-mono text-body tabular-nums",
              series.red ? "text-warn-text" : "text-muted-foreground",
            )}
          >
            {series.red && <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />}7 losses
            in a row = −{series.seven} %, 10 = −{series.ten} %
          </p>
          {hint && (
            <p role="status" className="text-body text-warn-text">
              {hint}
            </p>
          )}
        </Block>

        <Block
          id="WB-02"
          title="Raise risk only with data"
          intro="Raising the cap opens a dialog with your numbers. A hint, never a hard lock."
        >
          <Row>
            <Check
              label="Risk-increase gate"
              checked={draft.raiseGate.on}
              onChange={(on) => set({ raiseGate: { ...draft.raiseGate, on } })}
            />
            <NumField
              label="Base risk (%)"
              value={draft.raiseGate.baseRiskPct}
              step="0.1"
              onChange={(v) =>
                v !== null && set({ raiseGate: { ...draft.raiseGate, baseRiskPct: v } })
              }
            />
            <NumField
              label="Documented trades needed"
              value={draft.raiseGate.need}
              onChange={(v) => v !== null && set({ raiseGate: { ...draft.raiseGate, need: v } })}
            />
            <NumField
              label="Months of data needed"
              value={draft.raiseGate.months}
              onChange={(v) => v !== null && set({ raiseGate: { ...draft.raiseGate, months: v } })}
            />
            <label className="grid gap-1 text-meta text-muted-foreground">
              Count trades since
              <Input
                type="date"
                value={draft.raiseGate.sinceDate}
                className="w-40"
                onChange={(e) =>
                  set({ raiseGate: { ...draft.raiseGate, sinceDate: e.target.value } })
                }
              />
            </label>
          </Row>
          <p className="font-mono text-meta tabular-nums text-muted-foreground">
            Now: {status.raise.months} months of data · {status.raise.documented}/
            {draft.raiseGate.need} documented trades
          </p>
          <div>
            <h4 className="mb-1 text-meta text-muted-foreground">Cap history</h4>
            {stored.riskCapHistory.length === 0 ? (
              <p className="text-body text-muted-foreground">No change yet.</p>
            ) : (
              <ul className="space-y-0.5 text-body">
                {[...stored.riskCapHistory].reverse().map((h, i) => (
                  <li key={`${h.date}${i}`} className="font-mono tabular-nums">
                    {h.date} · {fmtPct(h.from)} → {fmtPct(h.to)}
                    {h.reason && (
                      <span className="font-sans text-muted-foreground"> · {h.reason}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Block>
      </Section>

      <Section title="Limits">
        <Block
          id="WB-03"
          title="Max drawdown line"
          intro="Set once, decided in advance. Prop accounts have their own rules in the prop tracker."
        >
          <Row>
            <NumField
              label="Max drawdown (%)"
              value={draft.maxDrawdownPct}
              nullable
              step="0.5"
              onChange={(maxDrawdownPct) => set({ maxDrawdownPct })}
            />
            <label className="grid min-w-64 flex-1 gap-1 text-meta text-muted-foreground">
              Reaction when hit
              <Input
                value={draft.drawdownReaction}
                maxLength={300}
                placeholder="What you do, decided today"
                onChange={(e) => set({ drawdownReaction: e.target.value })}
              />
            </label>
          </Row>
          <DrawdownNow status={status} limit={draft.maxDrawdownPct} />
        </Block>

        <Block
          id="WB-04"
          title="Open risk and correlation"
          intro="Positions that move together count as one bet."
        >
          <Row>
            <NumField
              label="Max open risk (%)"
              value={draft.maxOpenRiskPct}
              step="0.5"
              onChange={(v) => v !== null && set({ maxOpenRiskPct: v })}
            />
            <NumField
              label="Max open positions"
              value={draft.maxPositions}
              onChange={(v) => v !== null && set({ maxPositions: v })}
            />
            <NumField
              label="Max risk per correlated group (%)"
              value={draft.groupRiskPct}
              nullable
              step="0.5"
              onChange={(groupRiskPct) => set({ groupRiskPct })}
            />
          </Row>
          <div className="space-y-2">
            <h4 className="text-meta text-muted-foreground">
              Groups (symbol roots, comma separated)
            </h4>
            {draft.groups.map((g, i) => (
              <div key={g.id} className="flex items-center gap-2">
                <Input
                  aria-label="Group name"
                  className="w-32"
                  value={g.name}
                  maxLength={30}
                  onChange={(e) =>
                    set({
                      groups: draft.groups.map((x, j) =>
                        j === i ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                />
                <GroupSymbols
                  symbols={g.symbols}
                  onChange={(symbols) =>
                    set({ groups: draft.groups.map((x, j) => (j === i ? { ...x, symbols } : x)) })
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${g.name}`}
                  onClick={() => set({ groups: draft.groups.filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                set({
                  groups: [
                    ...draft.groups,
                    { id: `g${Date.now().toString(36)}`, name: "New group", symbols: [] },
                  ],
                })
              }
            >
              <Plus /> Add group
            </Button>
          </div>
          <p className="font-mono text-body tabular-nums text-muted-foreground">
            Open risk now: {open.totalPct === null ? "–" : fmtPct(open.totalPct)}
            {open.groups.length > 0 &&
              ` · ${open.groups.map((g) => `${g.name} ${g.direction} ${fmtPct(g.riskPct)}`).join(", ")}`}
            {open.unknown > 0 && ` · ${open.unknown} risk unknown`}
          </p>
        </Block>

        <Block
          id="LIFE-FIT"
          title="Trading window & life fit"
          intro="A system has to fit your real week, or it breaks at the first conflict."
        >
          <Row>
            <NumField
              label="Realistic daily screen time (hours)"
              value={draft.lifeFit.screenHours}
              nullable
              step="0.5"
              onChange={(screenHours) => set({ lifeFit: { ...draft.lifeFit, screenHours } })}
            />
            <div className="grid gap-1 text-meta text-muted-foreground">
              Allowed timeframes
              <div className="flex gap-1.5">
                {TIMEFRAME_CHIPS.map((tf) => (
                  <Chip
                    key={tf}
                    active={draft.lifeFit.allowedTfs.includes(tf)}
                    onClick={() =>
                      set({
                        lifeFit: {
                          ...draft.lifeFit,
                          allowedTfs: draft.lifeFit.allowedTfs.includes(tf)
                            ? draft.lifeFit.allowedTfs.filter((x) => x !== tf)
                            : [...draft.lifeFit.allowedTfs, tf],
                        },
                      })
                    }
                  >
                    {tf}
                  </Chip>
                ))}
              </div>
            </div>
          </Row>
          <label className="grid gap-1 text-meta text-muted-foreground">
            Times / commitments I never trade ({draft.lifeFit.noTradeNote.length}/160)
            <Input
              value={draft.lifeFit.noTradeNote}
              maxLength={160}
              placeholder="e.g. Only the NY window 14:30–17:00 CET"
              onChange={(e) => set({ lifeFit: { ...draft.lifeFit, noTradeNote: e.target.value } })}
            />
          </label>
        </Block>
      </Section>

      <Section title="Windows">
        <Block
          id="WB-05"
          title="Size-reduction windows"
          intro="After a streak the next trades run at reduced size. The banner only reads the numbers."
        >
          <Row>
            <NumField
              label="Pause after streak of"
              value={draft.streak}
              onChange={(v) => v !== null && set({ streak: v })}
            />
            <NumField
              label="Max trades / day"
              value={draft.maxTrades}
              nullable
              onChange={(maxTrades) => set({ maxTrades })}
            />
            <NumField
              label="Daily loss limit $"
              sensitive
              value={draft.dailyLoss}
              nullable
              onChange={(dailyLoss) => set({ dailyLoss })}
            />
          </Row>
          <Row>
            <NumField
              label="Size cut after streak (%)"
              value={draft.cutPct}
              onChange={(v) => v !== null && set({ cutPct: v })}
            />
            <NumField
              label="Trades in window"
              value={draft.windowTrades}
              onChange={(v) => v !== null && set({ windowTrades: v })}
            />
            <NumField
              label="Big winning week (R)"
              value={draft.bigWeekR}
              nullable
              onChange={(bigWeekR) => set({ bigWeekR })}
            />
            <NumField
              label="Reduced size after big week (%)"
              value={draft.bigWeekSizePct}
              onChange={(v) => v !== null && set({ bigWeekSizePct: v })}
            />
          </Row>
          <Check
            label="Low win-rate regime cut (036 p. 1)"
            checked={draft.lowWrWindow.enabled}
            onChange={(enabled) => set({ lowWrWindow: { ...draft.lowWrWindow, enabled } })}
          />
          <Row>
            <NumField
              label="Last N closed trades"
              value={draft.lowWrWindow.lookbackTrades}
              onChange={(v) =>
                v !== null && set({ lowWrWindow: { ...draft.lowWrWindow, lookbackTrades: v } })
              }
            />
            <NumField
              label="Below win rate (%)"
              value={draft.lowWrWindow.minWrPct}
              onChange={(v) =>
                v !== null && set({ lowWrWindow: { ...draft.lowWrWindow, minWrPct: v } })
              }
            />
            <NumField
              label="Cut size by (%)"
              value={draft.lowWrWindow.cutPct}
              onChange={(v) =>
                v !== null && set({ lowWrWindow: { ...draft.lowWrWindow, cutPct: v } })
              }
            />
          </Row>
          <p className="text-body text-muted-foreground">
            {status.window.active
              ? redact(status.window.message)
              : "No size-reduction window active."}
            {status.bigWeek && ` ${redact(status.bigWeek)}.`}
            {status.lowWr.active && ` ${status.lowWr.message}`}
          </p>
        </Block>
        <Block
          id="WB-18"
          title="In the trade"
          intro="Soft reminders on the plan sheet while a position is open. They never lock anything."
        >
          <Row>
            <NumField
              label="Buffer after a stop-out (min, 5 to 60)"
              value={draft.stopoutBufferMin}
              onChange={(v) => v !== null && set({ stopoutBufferMin: v })}
            />
          </Row>
          <Check
            label="Equilibrium chip in trade (partials at the middle of the range)"
            checked={draft.eqChip}
            onChange={(eqChip) => set({ eqChip })}
          />
        </Block>
      </Section>

      <Section title="If-then rules">
        <Block
          id="WB-06"
          title="If-then rules for emotions"
          intro="Written now, shown when it happens. Text only, never a lock. All optional."
        >
          <div className="space-y-3">
            {draft.contingencies.map((c, i) => (
              <label key={`${c.prompt}${i}`} className="grid gap-1 text-meta text-muted-foreground">
                {c.prompt}
                <Textarea
                  rows={2}
                  maxLength={500}
                  aria-label={`My written rule: ${c.prompt}`}
                  placeholder="My written rule"
                  value={c.rule}
                  onChange={(e) =>
                    set({
                      contingencies: draft.contingencies.map((x, j) =>
                        j === i ? { ...x, rule: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                set({
                  contingencies: [
                    ...draft.contingencies,
                    { prompt: "My own situation…", rule: "" },
                  ],
                })
              }
            >
              <Plus /> Add rule
            </Button>
            <NumField
              label="Show rule 1 when the week is up (%)"
              value={draft.weekGainTriggerPct}
              nullable
              onChange={(weekGainTriggerPct) => set({ weekGainTriggerPct })}
            />
          </div>
        </Block>
      </Section>

      <Section title="Notes for the AI">
        <label className="grid gap-1 text-meta text-muted-foreground">
          Free text about how you trade ({draft.notesForAi.length}/2000)
          <Textarea
            rows={4}
            maxLength={2000}
            value={draft.notesForAi}
            onChange={(e) => set({ notesForAi: e.target.value })}
          />
        </label>
      </Section>

      {dirty && (
        <div className="sticky bottom-0 z-[var(--z-sticky)] flex items-center gap-3 border-t bg-background py-3">
          <Button onClick={save}>Save rules</Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(stored);
              setError("");
            }}
          >
            Discard changes
          </Button>
          {error && (
            <span role="alert" className="text-meta text-danger-text">
              {error}
            </span>
          )}
        </div>
      )}

      {raising && (
        <RaiseDialog
          rb={stored}
          to={draft.maxRiskPct}
          status={status}
          onCancel={() => setRaising(false)}
          onConfirm={async (reason) => {
            if (await write({ capReason: reason })) setRaising(false);
          }}
        />
      )}
    </div>
  );
}

function GroupSymbols({
  symbols,
  onChange,
}: {
  symbols: string[];
  onChange: (s: string[]) => void;
}) {
  const [text, setText] = useState(symbols.join(", "));
  return (
    <Input
      aria-label="Symbol roots"
      className="flex-1 font-mono"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean),
        );
      }}
    />
  );
}

function DrawdownNow({ status, limit }: { status: RulebookStatus; limit: number | null }) {
  if (limit === null)
    return <p className="text-body text-muted-foreground">No line set: no banner.</p>;
  const dd = status.drawdown;
  if (dd.level === "none")
    return (
      <p className="text-body text-muted-foreground">
        No equity data yet. Add a start balance to an account.
      </p>
    );
  return (
    <p
      className={cn(
        "font-mono text-body tabular-nums",
        dd.level === "red"
          ? "text-danger-text"
          : dd.level === "yellow"
            ? "text-warn-text"
            : "text-muted-foreground",
      )}
    >
      Now: {fmtPct(dd.ddPct)} below the equity peak · {Math.round(dd.ratio * 100)} % of the line
    </p>
  );
}

const WAIT_SECONDS = 10;

/** WB-02: raising the cap shows your numbers first, needs a reason and a 10-second pause. */
function RaiseDialog({
  rb,
  to,
  status,
  onCancel,
  onConfirm,
}: {
  rb: RulebookData;
  to: number;
  status: RulebookStatus;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const hidden = usePrivacy();
  const redact = useRedact();
  const [reason, setReason] = useState("");
  const [left, setLeft] = useState(WAIT_SECONDS);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const r = evaluateRaise(rb, status.raise, rb.maxRiskPct);
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Change risk cap: {fmtPct(rb.maxRiskPct)} → {fmtPct(to)}
          </DialogTitle>
          <DialogDescription>Look at your own numbers before you raise the risk.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ul className="space-y-1 font-mono text-body tabular-nums">
            <li className={status.raise.months < rb.raiseGate.months ? "text-danger-text" : ""}>
              Months with data: {status.raise.months} / {rb.raiseGate.months}
            </li>
            <li className={status.raise.netPnl <= 0 ? "text-danger-text" : ""}>
              Net P&amp;L: {hidden ? "••••" : Math.round(status.raise.netPnl)}
            </li>
            <li>
              Plans followed:{" "}
              {status.raise.followedShare === null
                ? "–"
                : `${Math.round(status.raise.followedShare * 100)} %`}
            </li>
            <li
              className={
                rb.raiseGate.on && status.raise.documented < rb.raiseGate.need
                  ? "text-danger-text"
                  : ""
              }
            >
              Documented trades {status.raise.documented} / {rb.raiseGate.need}
            </li>
          </ul>
          <section className="space-y-1 text-meta" aria-label="Size audit and threshold ladder">
            <p className="text-muted-foreground">
              Size audit, on paper: time per week for charts · who depends on the money · would a
              lost account change your life · how you behaved after the last three losses · which
              setups are proven, not just read.
            </p>
            <ul className="space-y-0.5 font-mono tabular-nums">
              <li>
                Plans followed in a row: {status.raise.streak} / {THRESHOLD_STREAK}
              </li>
              <li>
                Plan broken after your last losses: {status.raise.afterLosses.broke} of{" "}
                {status.raise.afterLosses.of}
              </li>
              <li>Plan breaks this week: {status.raise.brokenWeek}</li>
            </ul>
            <p className="text-warn-text">
              Step up only after {THRESHOLD_STREAK} trades in a row with the plan followed and a
              positive result in R. Next step: about {fmtPct(stepUp(rb.maxRiskPct))}.
            </p>
            {status.raise.brokenWeek >= 2 && (
              <p className="text-warn-text">
                Two plan breaks this week: one step back, without ego.
              </p>
            )}
          </section>
          <p role="status" className={cn("text-body", r.red && "text-danger-text")}>
            {redact(r.message)}
          </p>
          {r.notes.map((n) => (
            <p key={n} className="text-meta text-muted-foreground">
              {n}
            </p>
          ))}
          <label className="grid gap-1 text-meta text-muted-foreground">
            Reason for raising
            <Textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel}>
              Stay at {fmtPct(rb.maxRiskPct)}
            </Button>
            <Button
              disabled={!reason.trim() || left > 0 || busy}
              onClick={async () => {
                setBusy(true);
                await onConfirm(reason.trim());
                setBusy(false);
              }}
            >
              Raise to {fmtPct(to)}
              {left > 0 ? ` (${left})` : ""}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
