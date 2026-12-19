"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { Fragment, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Trash2,
  ArrowDown,
  ArrowUp,
  Scale,
} from "lucide-react";
import { SessionCharts } from "./session-charts";
import { EquityArea } from "@/components/charts/equity-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import type { ReportSide, StrategyReport as Report } from "@/lib/backtest";
import { computeBacktestMetrics, executionAssumptions } from "@/lib/backtest-engine";
import { cn, fmtPercent, fmtR, pnlClass } from "@/lib/utils";
import { postJson, useApi } from "@/lib/use-api";
import {
  filterSortTrades,
  realityCheck,
  sessionCsv,
  type TradeListOptions,
} from "@/lib/backtest-practice";
import { ChallengePanel } from "./challenge-panel";
import type { BacktestSession, BacktestTrade } from "./types";
import { useMoney } from "@/lib/use-money";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const fmtPf = (pf: number | null) => (pf === null ? "∞" : pf.toFixed(2));
const fmtRatio = (v: number | null) => (v === null ? "–" : v.toFixed(2));
const fmtHold = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min >= 120 ? `${(min / 60).toFixed(1)} h` : `${min} min`;
};
const TABS = ["overview", "performance", "trades", "challenge"] as const;

/** Saves the session's trades as a CSV file (no server round trip). */
function downloadCsv(name: string, trades: BacktestTrade[]) {
  const url = URL.createObjectURL(
    new Blob([sessionCsv(trades)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^\w.-]+/g, "_")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** TradingView "Strategy Tester" for one backtest session. */
export function StrategyReport({
  session,
  report,
  trades,
  playbooks,
  onChanged,
}: {
  session: BacktestSession;
  report: Report;
  trades: BacktestTrade[];
  playbooks: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const money = useMoney();
  const a = report.all;
  const expectancy = a.trades ? a.netPnl / a.trades : 0;
  const metrics = computeBacktestMetrics(trades, session.startBalance);
  const assumptions = executionAssumptions(session.fillModel ?? "classic", {
    takerFeeBps: session.feeBps ?? 4.5,
    makerFeeBps: session.makerFeeBps ?? 1.5,
    slippageTicks: session.slippageTicks ?? 0,
  });
  // the open tab lives in the URL (?tab=), so it survives a reload and can be shared
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get("tab");
  const tab = TABS.find((t) => t === asked) ?? "overview";
  const setTab = (next: string) => {
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };
  return (
    <Tabs value={tab} onValueChange={setTab} className="rounded-lg border bg-card p-3">
      <ul
        aria-label="Reality-Check (5 Risiken)"
        className="mb-2 space-y-0.5 rounded-lg border bg-background/40 px-3 py-2 text-meta text-muted-foreground"
      >
        {realityCheck(trades).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <TabsList>
          <TabsTrigger value="overview">Übersicht</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="trades">Trades ({trades.length})</TabsTrigger>
          <TabsTrigger value="challenge">Prop-Challenge</TabsTrigger>
        </TabsList>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={!trades.length}
            onClick={() => downloadCsv(session.name, trades)}
          >
            <Download /> CSV exportieren
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/reports">
              <Scale /> Backtest vs. Live
            </Link>
          </Button>
        </div>
      </div>

      <TabsContent value="challenge">
        <ChallengePanel
          key={session.challengeJson ?? "none"}
          session={session}
          trades={trades}
          onSaved={onChanged}
        />
      </TabsContent>

      <TabsContent value="overview" className="space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi
            label="Netto-P&L"
            value={money(a.netPnl)}
            sub={fmtPercent(report.returnPct, 2)}
            tone={a.netPnl}
          />
          <Kpi label="Trades" value={String(a.trades)} sub={`${a.wins} W · ${a.losses} L`} />
          <Kpi label="Trefferquote" value={fmtPercent(a.winRate)} />
          <Kpi label="Profit-Faktor" value={a.trades ? fmtPf(a.profitFactor) : "–"} />
          <Kpi
            label="Max. Drawdown"
            value={money(-report.maxDrawdown)}
            sub={fmtPercent(report.maxDrawdownPct, 2)}
            tone={report.maxDrawdown ? -1 : 0}
          />
          <Kpi
            label="Erwartung / Trade"
            value={money(expectancy)}
            sub={`Ø ${fmtR(a.avgR)}`}
            tone={expectancy}
          />
        </div>
        {trades.length ? (
          <EquityArea
            data={report.equity.map((point) => ({
              t: new Date(point.at || Date.now()).toISOString(),
              cumNetPnl: point.balance - report.startBalance,
            }))}
            height={220}
            valueLabel="Netto-P&L kumuliert"
          />
        ) : (
          <p className="py-12 text-center text-body text-muted-foreground">
            Noch keine Backtest-Trades in dieser Session. Platziere rechts eine Order und spule vor.
            Jeder geschlossene Trade landet automatisch hier.
          </p>
        )}
      </TabsContent>

      <TabsContent value="performance">
        <SessionCharts trades={trades} />
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kennzahl</TableHead>
              <TableHead className="text-right">Alle</TableHead>
              <TableHead className="text-right">Long</TableHead>
              <TableHead className="text-right">Short</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {PERFORMANCE_ROWS.map(([label, pick, isMoney]) => (
              <TableRow key={label}>
                <TableCell className="text-muted-foreground">{label}</TableCell>
                {[report.all, report.long, report.short].map((s, i) => {
                  const v = pick(s);
                  return (
                    <TableCell
                      key={i}
                      className={cn(
                        "text-right font-mono tabular-nums",
                        isMoney && pnlClass(Number(v)),
                      )}
                    >
                      {typeof v === "number" && isMoney ? money(v) : v}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="text-muted-foreground">Max. Verlustserie</TableCell>
              <TableCell className="text-right font-mono tabular-nums" colSpan={3}>
                {report.maxConsecutiveLosses} Trades
              </TableCell>
            </TableRow>
            {(
              [
                ["Erwartung (R)", fmtR(metrics.expectancyR)],
                ["Sharpe (pro Trade)", fmtRatio(metrics.sharpe)],
                ["Sortino (pro Trade)", fmtRatio(metrics.sortino)],
                ["Max. Drawdown (R)", fmtR(-metrics.maxDrawdownR)],
                ["Ø Haltedauer", metrics.trades ? fmtHold(metrics.avgHoldMs) : "–"],
                ["Längste Gewinnserie", `${metrics.maxWinStreak} Trades`],
              ] as const
            ).map(([label, value]) => (
              <TableRow key={label}>
                <TableCell className="text-muted-foreground">{label}</TableCell>
                <TableCell className="text-right font-mono tabular-nums" colSpan={3}>
                  {value}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ul
          aria-label="Ausführungsannahmen (Backtest)"
          className="mt-2 space-y-0.5 rounded-lg border bg-background/40 px-3 py-2 text-meta text-muted-foreground"
        >
          {assumptions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </TabsContent>

      <TabsContent value="trades">
        <TradeList trades={trades} playbooks={playbooks} onChanged={onChanged} />
      </TabsContent>
    </Tabs>
  );
}

const PERFORMANCE_ROWS: [string, (s: ReportSide) => string | number, boolean][] = [
  ["Netto-P&L", (s) => s.netPnl, true],
  ["Bruttogewinn", (s) => s.grossProfit, true],
  ["Bruttoverlust", (s) => -s.grossLoss, true],
  ["Trades", (s) => String(s.trades), false],
  ["Trefferquote", (s) => fmtPercent(s.winRate), false],
  ["Profit-Faktor", (s) => (s.trades ? fmtPf(s.profitFactor) : "–"), false],
  ["Ø Gewinn", (s) => s.avgWin, true],
  ["Ø Verlust", (s) => s.avgLoss, true],
  ["Größter Gewinn", (s) => s.largestWin, true],
  ["Größter Verlust", (s) => s.largestLoss, true],
  ["Summe R", (s) => fmtR(s.totalR), false],
  ["Ø R pro Trade", (s) => fmtR(s.avgR), false],
];

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: number;
}) {
  return (
    <div className="rounded-lg border bg-background/40 px-3 py-2">
      <div className="text-meta text-muted-foreground">{label}</div>
      <div
        className={cn(
          "font-mono text-title font-semibold tabular-nums",
          tone !== undefined && pnlClass(tone),
        )}
      >
        {value}
      </div>
      {sub && <div className="font-mono text-meta tabular-nums text-muted-foreground">{sub}</div>}
    </div>
  );
}

function TradeList({
  trades,
  playbooks,
  onChanged,
}: {
  trades: BacktestTrade[];
  playbooks: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const money = useMoney();
  const [open, setOpen] = useState<string | null>(null);
  const [opts, setOpts] = useState<TradeListOptions>({ sort: "date", dir: "desc" });
  const { ask, dialog } = useConfirm();
  if (!trades.length)
    return <p className="py-6 text-center text-body text-muted-foreground">Noch keine Trades.</p>;
  const setup = (id: string | null) => playbooks.find((p) => p.id === id)?.name ?? "";
  let cumulative = 0;
  const numbered = new Map(
    trades.map((t, i) => [t.id, { t, n: i + 1, cum: (cumulative += t.pnl) }] as const),
  );
  const rows = filterSortTrades(trades, opts).map((t) => numbered.get(t.id)!);
  const emotions = [...new Set(trades.map((t) => t.emotion).filter((e): e is string => !!e))];
  const pick =
    "h-8 rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-2 text-meta focus-ring";
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-meta">
        <label className="flex items-center gap-1">
          Sortieren
          <select
            className={pick}
            value={`${opts.sort}:${opts.dir}`}
            onChange={(e) => {
              const [sort, dir] = e.target.value.split(":");
              setOpts((o) => ({
                ...o,
                sort: sort as TradeListOptions["sort"],
                dir: dir as TradeListOptions["dir"],
              }));
            }}
          >
            <option value="date:desc">Neueste zuerst</option>
            <option value="date:asc">Älteste zuerst</option>
            <option value="r:desc">R, höchste zuerst</option>
            <option value="r:asc">R, niedrigste zuerst</option>
            <option value="pnl:desc">P&amp;L, höchste zuerst</option>
            <option value="pnl:asc">P&amp;L, niedrigste zuerst</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          Ergebnis
          <select
            className={pick}
            value={opts.result ?? "all"}
            onChange={(e) =>
              setOpts((o) => ({ ...o, result: e.target.value as TradeListOptions["result"] }))
            }
          >
            <option value="all">Alle</option>
            <option value="win">Gewinner</option>
            <option value="loss">Verlierer</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          Plan
          <select
            className={pick}
            value={opts.plan ?? "all"}
            onChange={(e) =>
              setOpts((o) => ({ ...o, plan: e.target.value as TradeListOptions["plan"] }))
            }
          >
            <option value="all">Alle</option>
            <option value="yes">Plan befolgt</option>
            <option value="no">Plan gebrochen</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          Setup
          <select
            className={pick}
            value={opts.playbookId ?? ""}
            onChange={(e) => setOpts((o) => ({ ...o, playbookId: e.target.value || undefined }))}
          >
            <option value="">Alle</option>
            {playbooks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {emotions.length > 0 && (
          <label className="flex items-center gap-1">
            Emotion
            <select
              className={pick}
              value={opts.emotion ?? ""}
              onChange={(e) => setOpts((o) => ({ ...o, emotion: e.target.value || undefined }))}
            >
              <option value="">Alle</option>
              {emotions.map((em) => (
                <option key={em} value={em}>
                  {em}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="ml-auto text-muted-foreground">
          {rows.length} von {trades.length} Trades
        </span>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>#</TableHead>
              <TableHead>Typ</TableHead>
              <TableHead>Entry</TableHead>
              <TableHead>Exit</TableHead>
              <TableHead className="text-right">Kontr.</TableHead>
              <TableHead className="text-right">P&L</TableHead>
              <TableHead className="text-right">R</TableHead>
              <TableHead className="text-right">Kumuliert</TableHead>
              <TableHead className="text-right">MFE / MAE</TableHead>
              <TableHead>Setup</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ t, n, cum }) => (
              <Fragment key={t.id}>
                <TableRow
                  className="cursor-pointer"
                  onClick={() => setOpen(open === t.id ? null : t.id)}
                >
                  <TableCell>
                    {open === t.id ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-meta text-muted-foreground">{n}</TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        "text-meta",
                        t.direction === "LONG" ? "text-profit" : "text-loss-text",
                      )}
                    >
                      {t.direction === "LONG" ? (
                        <>
                          <ArrowUp aria-hidden="true" className="mr-1 inline size-3" />
                          Long
                        </>
                      ) : (
                        <>
                          <ArrowDown aria-hidden="true" className="mr-1 inline size-3" />
                          Short
                        </>
                      )}
                    </span>
                    <span className="ml-1 text-meta text-muted-foreground">
                      {t.orderType} · {t.timeframe}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-meta tabular-nums">
                    {t.entry.toFixed(2)}
                    <div className="text-meta text-muted-foreground">{fmtTime(t.entryAt)}</div>
                  </TableCell>
                  <TableCell className="font-mono text-meta tabular-nums">
                    {t.exit.toFixed(2)}
                    <div className="text-meta text-muted-foreground">
                      {fmtTime(t.exitAt)} ·{" "}
                      {t.exitReason === "stop"
                        ? "Stop"
                        : t.exitReason === "target"
                          ? "Ziel"
                          : "Manuell"}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-meta tabular-nums">
                    {t.contracts}
                  </TableCell>
                  <TableCell
                    className={cn("text-right font-mono text-meta tabular-nums", pnlClass(t.pnl))}
                  >
                    {money(t.pnl)}
                  </TableCell>
                  <TableCell
                    className={cn("text-right font-mono text-meta tabular-nums", pnlClass(t.r))}
                  >
                    {fmtR(t.r)}
                  </TableCell>
                  <TableCell
                    className={cn("text-right font-mono text-meta tabular-nums", pnlClass(cum))}
                  >
                    {money(cum)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-meta tabular-nums text-muted-foreground">
                    {t.mfeR.toFixed(2)} / {t.maeR.toFixed(2)}
                  </TableCell>
                  <TableCell className="max-w-32 truncate text-meta">
                    {setup(t.playbookId)}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label="Backtest-Trade löschen"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (
                          !(await ask({
                            title: `Backtest-Trade #${n} löschen?`,
                            confirm: "Löschen",
                            cancel: "Abbrechen",
                          }))
                        )
                          return;
                        await postJson(`/api/backtest/trades/${t.id}`, undefined, "DELETE");
                        onChanged();
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
                {open === t.id && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={12}>
                      <TradeDetail trade={t} onChanged={onChanged} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
      {dialog}
    </>
  );
}

function TradeDetail({ trade, onChanged }: { trade: BacktestTrade; onChanged: () => void }) {
  const money = useMoney();
  const [shareError, setShareError] = useState("");
  const { data } = useApi<{ attachments: { id: string; name: string }[] }>(
    `/api/attachments?type=backtest-trade&id=${trade.id}`,
  );
  const notes: [string, string][] = [
    ["Bias", trade.bias],
    ["Plan", trade.notes],
    ["Fehler", trade.mistakes],
    ["Lernpunkt", trade.learnings],
    ["Gedanken", trade.thoughts ?? ""],
    [
      "Exits",
      trade.exitsJson
        ? (JSON.parse(trade.exitsJson) as { price: number; qty: number; reason: string }[])
            .map((x) => `${x.reason.toUpperCase()} ${x.qty} @ ${x.price.toFixed(2)}`)
            .join(" · ")
        : "",
    ],
    [
      "Zustand",
      [
        trade.followedPlan == null ? "" : trade.followedPlan ? "Plan befolgt" : "Plan gebrochen",
        trade.emotion ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
    ],
  ];
  const shot = data?.attachments[0];
  return (
    <div className="grid gap-3 py-1 md:grid-cols-[1fr_2fr]">
      <dl className="space-y-1.5 text-meta">
        <div className="flex gap-2">
          <dt className="w-20 shrink-0 text-muted-foreground">Stop / Ziel</dt>
          <dd className="font-mono">
            {trade.stop.toFixed(2)} / {trade.target?.toFixed(2) ?? "–"}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-20 shrink-0 text-muted-foreground">Kosten</dt>
          <dd className="font-mono">{money(-trade.commission)}</dd>
        </div>
        {trade.playbookId && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                setShareError("");
                try {
                  await postJson(
                    `/api/backtest/trades/${trade.id}`,
                    { isReference: !trade.isReference },
                    "PATCH",
                  );
                  onChanged();
                } catch (e) {
                  setShareError(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              {trade.isReference
                ? "Referenz im Playbook entfernen"
                : "Als Playbook-Referenz teilen"}
            </Button>
            {shareError && (
              <span role="alert" className="text-danger-text">
                {shareError}
              </span>
            )}
          </div>
        )}
        {notes
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
              <dd className="whitespace-pre-wrap">{v}</dd>
            </div>
          ))}
      </dl>
      {shot ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/attachments/${shot.id}`}
          alt={`Chart beim Exit von Trade ${trade.id}`}
          className="w-full rounded-lg border"
        />
      ) : (
        <p className="text-meta text-muted-foreground">Kein Screenshot gespeichert.</p>
      )}
    </div>
  );
}
