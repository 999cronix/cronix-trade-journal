"use client";
import { AiNotice } from "@/components/ai-notice";
import { Checkbox } from "@/components/ui/checkbox";

import { use, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Sparkles, Star, ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { Pnl } from "@/components/pnl";
import { MonetaryValue, MonetaryField } from "@/components/privacy";
import { TradeMarketData } from "@/components/trade-market-data";
import { EquityArea } from "@/components/charts/equity-area";
import { VoiceNote } from "@/components/voice-note";
import { NoteFields } from "@/components/note-fields";
import {
  EntryTypeChips,
  LeakCheck,
  MistakeChips,
  QuadrantBadge,
  type PlanForReview,
} from "@/components/inline-trade-review-list";
import { quadrantOf } from "@/lib/inline-review";
import { Badge } from "@/components/ui/badge";
import { EMOTIONS, MARKET_PHASES } from "@/lib/trade-plan";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RichEditor, type RichEditorHandle } from "@/components/rich-editor";
import { Attachments } from "@/components/attachments";
import { AddExecutionDialog } from "@/components/add-execution-dialog";
import { EditExecutionDialog } from "@/components/edit-execution-dialog";
import { ReviewExport } from "@/components/review-export";
import { RuleChecklist } from "@/components/rule-checklist";
import { useAutosave } from "@/lib/use-autosave";
import { postJson, useApi } from "@/lib/use-api";
import { fmtDuration, fmtMoney, fmtNumber, fmtPercent } from "@/lib/utils";
import { tradeKeyFromSegment, tradePath } from "@/lib/trade-links";
import { formatTimestamp } from "@/lib/timezone";
import { MentorSources } from "@/components/mentor-sources";

interface TradeDetail {
  riskAmount: number | null;
  openQuantity: number;
  realizedR: number | null;
  plannedR: number | null;
  contractMultiplier: number | null;
  currency: string;
  key: string;
  accountId: string;
  symbol: string;
  assetClass: string | null;
  direction: "long" | "short";
  status: string;
  openedAt: string;
  closedAt: string | null;
  quantity: number;
  avgEntry: number;
  avgExit: number | null;
  grossPnl: number;
  fees: number;
  netPnl: number;
  durationMs: number | null;
  exitsJson: string;
  notes: string | null;
  tagsJson: string | null;
  mistakesJson: string | null;
  playbookId: string | null;
  rating: number | null;
  stopLoss: number | null;
  profitTarget: number | null;
  reviewedAt: string | null;
  followedPlan: boolean | null;
  emotion: string | null;
  marketPhase: string | null;
  entryType: string | null;
  planAdherenceScore: number | null;
}

interface ExecutionRow {
  id: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
  source: "sync" | "import" | "manual";
}

export default function TradePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = use(params);
  const tradeKey = tradeKeyFromSegment(key);
  return <TradeView key={tradeKey} tradeKey={tradeKey} />;
}

function TradeView({ tradeKey }: { tradeKey: string }) {
  const router = useRouter();
  const moved = useSearchParams().get("moved") === "1";
  const { data, error, refresh } = useApi<{
    trade: TradeDetail;
    executions: ExecutionRow[];
    timeZone: string;
    uploads: { id: string; fileName: string; createdAt: string }[];
    context: { phase: string; weekTypes: string[] | null };
  }>(`/api/trades/${encodeURIComponent(tradeKey)}`);

  // Editing a fill can change which trade it belongs to (e.g. a new opening time changes that
  // trade's identity) — follow it to its current page instead of refreshing a key that's gone.
  const onExecutionSaved = (newTradeKey: string | null) => {
    if (newTradeKey && newTradeKey !== tradeKey)
      router.replace(`${tradePath(newTradeKey)}?moved=1`);
    else refresh();
  };
  const onExecutionDeleted = (newTradeKey: string | null) => {
    if (!newTradeKey) router.replace("/trades");
    else onExecutionSaved(newTradeKey);
  };
  useEffect(() => {
    if (moved) router.replace(tradePath(tradeKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [aiBusy, setAiBusy] = useState(false);
  const [critique, setCritique] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<number[]>([]);
  const [sources, setSources] = useState<{ id: string; title: string }[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);

  if (!data) {
    return (
      <div>
        <FilterBar title="Trade" />
        <div className="p-4">
          {error ? (
            <p role="alert" className="text-body text-danger-text">
              {error}
            </p>
          ) : (
            <Skeleton className="h-96" />
          )}
        </div>
      </div>
    );
  }
  const { trade, executions, timeZone } = data;
  const movedBanner = moved && (
    <p className="mb-3 text-body text-muted-foreground" role="status">
      This edit changed the fill's time, so it now opens a different trade — you've been moved to
      its current page.
    </p>
  );

  const patch = async (body: Record<string, unknown>) => {
    if (Object.keys(body).length)
      await postJson(`/api/trades/${encodeURIComponent(tradeKey)}`, body, "PATCH");
    refresh();
  };

  const runningPnl = (() => {
    const exits = JSON.parse(trade.exitsJson) as {
      executionId: string;
      grossPnl: number;
      quantity: number;
    }[];
    const times = new Map(executions.map((e) => [e.id, e.executedAt]));
    const totalExitQty = exits.reduce((total, exit) => total + exit.quantity, 0);
    let cum = 0;
    return exits
      .map((exit) => ({
        t: times.get(exit.executionId) ?? trade.openedAt,
        pnl: exit.grossPnl - (totalExitQty > 0 ? trade.fees * (exit.quantity / totalExitQty) : 0),
      }))
      .sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
      .map((event) => ({
        t: formatTimestamp(event.t, timeZone).slice(11, 16),
        cumNetPnl: (cum += event.pnl),
      }));
  })();

  const askCritique = async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const result = await postJson<{
        critique: string;
        unverified: number[];
        sources?: { id: string; title: string }[];
      }>("/api/ai/critique", { key: tradeKey });
      setCritique(result.critique);
      setUnverified(result.unverified ?? []);
      setSources(result.sources ?? []);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "AI critique failed");
    } finally {
      setAiBusy(false);
    }
  };

  const riskAmount = trade.riskAmount;

  return (
    <div>
      <FilterBar title={`${trade.symbol} · ${trade.direction.toUpperCase()}`} />
      {movedBanner && <div className="px-4 pt-4">{movedBanner}</div>}
      <div className="grid gap-3 p-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-3 xl:col-span-2">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
              <div>
                <div className="text-meta text-muted-foreground">Net P&L</div>
                <Pnl value={trade.netPnl} className="text-figure-sm font-semibold" />
              </div>
              <Badge
                variant={
                  trade.status === "win" ? "profit" : trade.status === "loss" ? "loss" : "secondary"
                }
                className="text-body"
              >
                {trade.status.toUpperCase()}
              </Badge>
              {data.uploads.map((u) => (
                <Badge key={u.id} variant="outline" title="Imported from this CSV upload">
                  {u.fileName} · {new Date(u.createdAt).toLocaleDateString()}
                </Badge>
              ))}
              <Meta label="Gross" value={fmtMoney(trade.grossPnl)} monetary />
              <Meta label="Fees" value={fmtMoney(trade.fees)} monetary />
              <Meta label="Volume" value={fmtNumber(trade.quantity, 4)} />
              <Meta label="Avg entry" value={fmtNumber(trade.avgEntry)} monetary />
              <Meta
                label="Avg exit"
                monetary
                value={trade.avgExit === null ? "open" : fmtNumber(trade.avgExit)}
              />
              {trade.status === "open" && (
                <Meta label="Open qty" value={fmtNumber(trade.openQuantity, 4)} />
              )}
              <Meta label="Duration" value={fmtDuration(trade.durationMs)} />
              <Meta
                label="Net / entry notional"
                value={fmtPercent(
                  trade.avgEntry * trade.quantity > 0 &&
                    (trade.contractMultiplier !== null ||
                      !["futures", "option", "forex", "cfd"].includes(trade.assetClass ?? ""))
                    ? trade.netPnl /
                        (Math.abs(trade.avgEntry) *
                          trade.quantity *
                          (trade.contractMultiplier ?? 1))
                    : null,
                  2,
                )}
              />
              <Meta
                label="Planned R"
                value={trade.plannedR === null ? "–" : `${fmtNumber(trade.plannedR)}R`}
              />
              <Meta
                label="Realized R"
                value={trade.realizedR === null ? "–" : `${fmtNumber(trade.realizedR)}R`}
              />
            </CardContent>
          </Card>

          <TradeMarketData trade={trade} executions={executions} />

          {runningPnl.length > 1 && (
            <Card>
              <CardHeader>
                <CardTitle>Running P&L</CardTitle>
                <p className="text-meta text-muted-foreground">Times in {timeZone}</p>
              </CardHeader>
              <CardContent>
                <EquityArea data={runningPnl} height={180} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Executions</CardTitle>
                <p className="text-meta text-muted-foreground">Times in {timeZone}</p>
              </div>
              <AddExecutionDialog
                accountId={trade.accountId}
                symbol={trade.symbol}
                closingSide={trade.direction === "long" ? "sell" : "buy"}
                openQuantity={trade.openQuantity}
                notBefore={executions.reduce(
                  (latest, e) => (e.executedAt > latest ? e.executedAt : latest),
                  trade.openedAt,
                )}
                onSaved={refresh}
              />
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Side</TableHead>
                    <TableHead>Quantity</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Fee</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const sorted = [...executions].sort((a, b) =>
                      a.executedAt.localeCompare(b.executedAt),
                    );
                    return sorted.map((execution, i) => (
                      <TableRow key={execution.id}>
                        <TableCell className="text-muted-foreground">
                          {formatTimestamp(execution.executedAt, timeZone)}
                        </TableCell>
                        <TableCell>
                          <span
                            className={
                              execution.side === "buy" ? "text-profit-text" : "text-loss-text"
                            }
                          >
                            {execution.side === "buy" ? (
                              <span className="inline-flex items-center gap-1">
                                <ArrowUp aria-hidden="true" className="size-3" />
                                BUY
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <ArrowDown aria-hidden="true" className="size-3" />
                                SELL
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="tnum">{fmtNumber(execution.quantity, 4)}</TableCell>
                        <TableCell className="tnum">
                          <MonetaryValue>{fmtNumber(execution.price)}</MonetaryValue>
                        </TableCell>
                        <TableCell className="tnum text-muted-foreground">
                          <MonetaryValue>{fmtMoney(execution.fee)}</MonetaryValue>
                        </TableCell>
                        <TableCell>
                          <EditExecutionDialog
                            accountId={trade.accountId}
                            execution={execution}
                            notBefore={sorted[i - 1]?.executedAt}
                            notAfter={sorted[i + 1]?.executedAt}
                            onSaved={onExecutionSaved}
                            onDeleted={onExecutionDeleted}
                          />
                        </TableCell>
                      </TableRow>
                    ));
                  })()}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-3">
          <AnnotationsCard key={trade.key} trade={trade} context={data.context} onPatch={patch} />
          <RuleChecklist tradeKey={trade.key} playbookId={trade.playbookId} />
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>AI review</CardTitle>
              <Button variant="outline" size="sm" onClick={askCritique} disabled={aiBusy}>
                <Sparkles />
                {aiBusy ? "Thinking…" : "Critique this trade"}
              </Button>
            </CardHeader>
            {aiError && (
              <CardContent>
                <AiNotice
                  error={aiError}
                  onRetry={() => void askCritique()}
                  onDismiss={() => setAiError(null)}
                />
              </CardContent>
            )}
            {critique && (
              <CardContent>
                <p className="whitespace-pre-wrap text-body leading-relaxed">{critique}</p>
                <p className="mt-2 text-meta text-muted-foreground">
                  {unverified.length ? (
                    <span className="inline-flex items-center gap-1">
                      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                      Not in your data, treat with care: {unverified.join(", ")}
                    </span>
                  ) : (
                    "Every number above comes from this trade, its plan or your rules."
                  )}
                </p>
                <MentorSources sources={sources} />
              </CardContent>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Meta({
  label,
  value,
  monetary = false,
}: {
  label: string;
  value: string;
  monetary?: boolean;
}) {
  return (
    <div>
      <div className="text-meta text-muted-foreground">{label}</div>
      <div className="tnum text-body">
        {monetary ? <MonetaryValue>{value}</MonetaryValue> : value}
      </div>
    </div>
  );
}

function AnnotationsCard({
  trade,
  context,
  onPatch,
}: {
  trade: TradeDetail;
  context: { phase: string; weekTypes: string[] | null };
  onPatch: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [notes, setNotes] = useState(trade.notes ?? "");
  const noteEditor = useRef<RichEditorHandle>(null);
  const [tags, setTags] = useState((JSON.parse(trade.tagsJson ?? "[]") as string[]).join(", "));
  const [mistakes, setMistakes] = useState(
    (JSON.parse(trade.mistakesJson ?? "[]") as string[]).join(", "),
  );
  const [stopLoss, setStopLoss] = useState(trade.stopLoss?.toString() ?? "");
  const [profitTarget, setProfitTarget] = useState(trade.profitTarget?.toString() ?? "");
  const { data: playbookData } = useApi<{ playbooks: { id: string; name: string }[] }>(
    "/api/playbooks",
  );
  const { data: planData } = useApi<{ plans: PlanForReview[] }>("/api/plans");
  const plan = planData?.plans.find((p) => p.tradeKey === trade.key);
  const quadrant = quadrantOf(trade.followedPlan, trade.status);
  const {
    save: debounced,
    status: saveStatus,
    flush,
  } = useAutosave(`/api/trades/${encodeURIComponent(trade.key)}`, "PATCH", () => void onPatch({}));

  const parseList = (value: string) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Journal this trade</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                onClick={() => void onPatch({ rating: trade.rating === star ? null : star })}
                aria-label={`Rate ${star} stars`}
              >
                <Star
                  className={`h-4 w-4 ${trade.rating !== null && star <= trade.rating ? "fill-current text-series-4 text-warn-text" : "text-muted-foreground"}`}
                />
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-body">
            <Checkbox
              checked={trade.reviewedAt !== null}
              onCheckedChange={(checked) => void onPatch({ reviewed: checked === true })}
            />
            Reviewed
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-meta text-muted-foreground">Stop loss</label>
            <MonetaryField>
              <Input
                value={stopLoss}
                onChange={(event) => {
                  setStopLoss(event.target.value);
                  debounced({
                    stopLoss: event.target.value === "" ? null : Number(event.target.value),
                  });
                }}
                placeholder="planned stop"
                inputMode="decimal"
              />
            </MonetaryField>
          </div>
          <div>
            <label className="text-meta text-muted-foreground">Profit target</label>
            <MonetaryField>
              <Input
                value={profitTarget}
                onChange={(event) => {
                  setProfitTarget(event.target.value);
                  debounced({
                    profitTarget: event.target.value === "" ? null : Number(event.target.value),
                  });
                }}
                placeholder="planned target"
                inputMode="decimal"
              />
            </MonetaryField>
          </div>
        </div>

        <div>
          <label className="text-meta text-muted-foreground">Playbook</label>
          <Select
            value={trade.playbookId ?? "none"}
            onValueChange={(value) => void onPatch({ playbookId: value === "none" ? null : value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="No playbook" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No playbook</SelectItem>
              {playbookData?.playbooks.map((playbook) => (
                <SelectItem key={playbook.id} value={playbook.id}>
                  {playbook.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="text-meta text-muted-foreground">Tags (comma-separated)</label>
          <Input
            value={tags}
            onChange={(event) => {
              setTags(event.target.value);
              debounced({ tags: parseList(event.target.value) });
            }}
            placeholder="breakout, A+ setup"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
          <div>
            <div className="mb-1 text-meta text-muted-foreground">Plan followed?</div>
            <div className="flex gap-1">
              {([true, false] as const).map((v) => (
                <Button
                  key={String(v)}
                  size="sm"
                  variant="outline"
                  aria-pressed={trade.followedPlan === v}
                  className={
                    trade.followedPlan === v
                      ? v
                        ? "border-profit bg-profit/15 text-profit-text hover:bg-profit/20"
                        : "border-loss bg-loss/15 text-loss-text hover:bg-loss/20"
                      : ""
                  }
                  onClick={() => {
                    // a trade executed to plan carries no mistake tag (the server clears it too)
                    if (v && trade.followedPlan !== true) setMistakes("");
                    void onPatch({ followedPlan: trade.followedPlan === v ? null : v });
                  }}
                >
                  {v ? "Followed" : "Broke it"}
                </Button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-meta text-muted-foreground">State of mind</div>
            <div className="flex flex-wrap gap-1">
              {EMOTIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  aria-pressed={trade.emotion === e}
                  onClick={() => void onPatch({ emotion: trade.emotion === e ? null : e })}
                  className={`rounded-md border px-2 py-1 text-meta transition-colors hover:bg-accent ${trade.emotion === e ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground" : ""}`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-meta text-muted-foreground">
            Market phase · journal: {context.phase}
            {context.weekTypes ? ` · ${context.weekTypes.join(" · ")} week` : ""}
          </div>
          <div className="flex flex-wrap gap-1">
            <span className="self-center text-meta text-muted-foreground">Your read:</span>
            {MARKET_PHASES.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={trade.marketPhase === p}
                onClick={() => void onPatch({ marketPhase: trade.marketPhase === p ? null : p })}
                className={`rounded-md border px-2 py-1 text-meta transition-colors hover:bg-accent ${trade.marketPhase === p ? "border-[var(--focus)] bg-[var(--selected-bg)] text-foreground" : ""}`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        {quadrant && <QuadrantBadge quadrant={quadrant} />}
        <LeakCheck plan={plan} trade={trade} />
        <div>
          <div className="mb-1 text-meta text-muted-foreground">Entry type</div>
          <EntryTypeChips
            value={trade.entryType}
            onChange={(next) => void onPatch({ entryType: next })}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-meta text-muted-foreground">Mistakes</label>
          <MistakeChips
            followed={trade.followedPlan}
            mistakes={parseList(mistakes)}
            onChange={(next) => {
              setMistakes(next.join(", "));
              debounced({ mistakes: next });
            }}
          />
          {trade.followedPlan !== true && (
            <Input
              value={mistakes}
              onChange={(event) => {
                setMistakes(event.target.value);
                debounced({ mistakes: parseList(event.target.value) });
              }}
              placeholder="chased entry, moved stop"
            />
          )}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-meta text-muted-foreground">Notes</label>
            <VoiceNote
              onPrepare={() => noteEditor.current?.focus()}
              onText={(text) => {
                const next = notes ? `${notes} ${text}` : text;
                setNotes(next);
                debounced({ notes: next });
              }}
            />
          </div>
          <div className="mb-2">
            <NoteFields
              tradeKey={trade.key}
              beforeRun={flush}
              onApply={(sugg) => {
                const nextTags = [...parseList(tags), ...sugg.tags.map((t) => t.value)];
                const nextMistakes = [...parseList(mistakes), ...sugg.mistakes.map((m) => m.value)];
                setTags(nextTags.join(", "));
                setMistakes(nextMistakes.join(", "));
                void onPatch({
                  tags: nextTags,
                  mistakes: nextMistakes,
                  ...(sugg.emotion ? { emotion: sugg.emotion.value } : {}),
                  ...(sugg.followedPlan ? { followedPlan: sugg.followedPlan.value } : {}),
                });
              }}
            />
          </div>
          <RichEditor
            editorRef={noteEditor}
            value={notes}
            onChange={(value) => {
              setNotes(value);
              debounced({ notes: value });
            }}
          />
          <div className="flex items-center justify-between text-meta text-muted-foreground">
            <span role="status">{saveStatus}</span>
            <Button variant="ghost" size="sm" onClick={() => void flush()}>
              Save now
            </Button>
          </div>
          <ReviewExport
            containsFinancialData
            document={{
              title: `${trade.symbol} · ${trade.direction} review`,
              subtitle: `${trade.openedAt} · ${trade.currency}`,
              lines: [
                `Status: ${trade.status} | Quantity: ${trade.quantity}`,
                `Entry: ${trade.avgEntry} | Exit: ${trade.avgExit ?? "Open"}`,
                `Net P&L: ${trade.netPnl.toFixed(2)} | Fees: ${trade.fees.toFixed(2)}`,
                `Stop: ${stopLoss || "Unspecified"} | Target: ${profitTarget || "Unspecified"}`,
                `Tags: ${tags || "None"} | Mistakes: ${mistakes || "None"}`,
                "",
                notes,
              ],
            }}
          />
          <Attachments type="trade" id={trade.key} />
        </div>
      </CardContent>
    </Card>
  );
}
