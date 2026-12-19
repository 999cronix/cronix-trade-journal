"use client";
import { LEAVE_MESSAGE, useLeaveGuard } from "@/hooks/use-leave-guard";
import { useConfirm } from "@/components/ui/use-confirm";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ClipboardCheck, FlaskConical, Plus, Trash2 } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { ReplayTrainer, type SessionSettingsChange } from "@/components/replay-trainer";
import { Button } from "@/components/ui/button";
import { strategyReport } from "@/lib/backtest";
import { cn, fmtPercent, pnlClass } from "@/lib/utils";
import { postJson, useApi } from "@/lib/use-api";
import { purgeDrawings, removeDrawings } from "./drawings";
import { BLIND_KEY } from "@/lib/backtest-practice";
import { createCursorSaver } from "@/lib/backtest-cursor-saver";
import { WrapUpDialog } from "./deliberate-practice-bar";
import { StartScreen } from "./start-screen";
import { StrategyReport } from "./strategy-report";
import type {
  BacktestSession,
  BacktestSessionSummary,
  BacktestTrade,
  ClosedTradeInput,
} from "./types";
import { useMoney } from "@/lib/use-money";

type Settings = SessionSettingsChange;

/** Backtest page: start screen without ?session, otherwise the replay + strategy report. */
export function BacktestWorkspace() {
  const money = useMoney();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeId = params.get("session");
  // before any early return: hooks must run in the same order on every render
  const { ask, dialog } = useConfirm();
  const [wrapUp, setWrapUp] = useState(false);
  const [blind, setBlind] = useState(() => {
    try {
      return localStorage.getItem(BLIND_KEY) === "1";
    } catch {
      return false;
    }
  });
  const { data: list, refresh: refreshList } = useApi<{
    sessions: BacktestSessionSummary[];
    traded: { symbol: string; entryAt: number }[];
  }>("/api/backtest/sessions");
  const { data: detail, refresh: refreshDetail } = useApi<{
    session: BacktestSession;
    trades: BacktestTrade[];
  }>(activeId ? `/api/backtest/sessions/${activeId}` : null);
  const { data: playbookData } = useApi<{ playbooks: { id: string; name: string }[] }>(
    "/api/playbooks",
  );

  // drawings of sessions that no longer exist (or of the old per-date trainer) are dropped
  useEffect(() => {
    if (list) purgeDrawings(list.sessions.map((s) => s.id));
  }, [list]);

  const session = detail && detail.session.id === activeId ? detail.session : null;
  const trades = useMemo(() => (session ? (detail?.trades ?? []) : []), [session, detail]);
  const report = useMemo(
    () => strategyReport(trades, session?.startBalance ?? 0),
    [trades, session?.startBalance],
  );

  const open = (id: string) => router.push(`${pathname}?session=${id}`, { scroll: false });
  // an open position/order or an unstored trade: closing the tab or clicking a link asks first
  const [unsaved, setUnsaved] = useState(false);
  useLeaveGuard(unsaved);
  const home = (force = false) => {
    if (!force && unsaved && !window.confirm(LEAVE_MESSAGE)) return;
    void saver.flush();
    refreshList();
    router.push(pathname, { scroll: false });
  };
  const refreshAll = () => {
    refreshDetail();
    refreshList();
  };

  // replay head / timeframe are saved a moment after the last move, and at once when the user
  // leaves (BT-05); a failed save is shown instead of swallowed
  const [saveError, setSaveError] = useState<string | null>(null);
  const saverRef = useRef<ReturnType<typeof createCursorSaver> | null>(null);
  if (!saverRef.current)
    saverRef.current = createCursorSaver({
      delayMs: 1200,
      onError: setSaveError,
      save: async (id, cursor) => {
        // keepalive lets the request outlive a closing tab
        const response = await fetch(`/api/backtest/sessions/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cursor),
          keepalive: true,
        });
        if (!response.ok) {
          const data = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? `Request failed (${response.status})`);
        }
      },
    });
  const saver = saverRef.current;
  useEffect(() => {
    const leave = () => void saver.flush();
    const hidden = () => document.visibilityState === "hidden" && leave();
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      leave();
    };
  }, [saver]);
  const onCursor = (cursorAt: number, timeframe: string) => {
    if (session) saver.push(session.id, { cursorAt, timeframe });
  };
  // saved together with the replay head, so a market switch reopens at the same moment
  const onSettings = async (change: Settings) => {
    if (!session) return;
    saver.cancel();
    await postJson(
      `/api/backtest/sessions/${session.id}`,
      { ...change, ...saver.last() },
      "PATCH",
    ).catch(() => {});
    refreshAll();
  };
  const onClosed = async (trade: ClosedTradeInput) => {
    const saved = await postJson<{ id: string; pnl: number; r: number }>(
      `/api/backtest/sessions/${session!.id}/trades`,
      trade,
    );
    refreshAll();
    return saved;
  };

  const finishSession = async (notes: string) => {
    if (!session) return;
    saver.cancel();
    await postJson(`/api/backtest/sessions/${session.id}`, { notes, ...saver.last() }, "PATCH");
    setWrapUp(false);
    home(true);
  };

  const deleteSession = async () => {
    if (!session) return;
    if (
      !(await ask({
        title: `Session "${session.name}" mit allen ${trades.length} Backtest-Trades löschen?`,
        confirm: "Löschen",
        cancel: "Abbrechen",
      }))
    )
      return;
    await postJson(`/api/backtest/sessions/${session.id}`, undefined, "DELETE");
    removeDrawings(session.id);
    home(true);
  };

  if (!activeId)
    return (
      <div lang="de">
        <FilterBar title="Backtest" />
        <StartScreen
          sessions={list?.sessions ?? []}
          traded={list?.traded ?? []}
          onOpen={open}
          onChanged={refreshList}
        />
      </div>
    );

  return (
    <>
      <div lang="de">
        <FilterBar
          title="Backtest"
          bare
          actions={
            <>
              <div className="flex min-w-0 items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => home()}>
                  <ArrowLeft /> Sessions
                </Button>
                {session && (
                  <span className="max-w-[16rem] truncate text-body font-semibold">
                    {blind ? "Blind-Session" : session.name}
                  </span>
                )}
              </div>
              {session && (
                <dl className="flex divide-x overflow-hidden rounded-lg border bg-card">
                  <Kpi label="Kontostand" value={money(report.endBalance).replace("+", "")} />
                  <Kpi
                    label="Netto-P&L"
                    value={`${money(report.all.netPnl)} (${fmtPercent(report.returnPct, 2)})`}
                    tone={report.all.netPnl}
                  />
                  <Kpi label="Trades" value={String(report.all.trades)} />
                  <Kpi label="Trefferquote" value={fmtPercent(report.all.winRate)} />
                </dl>
              )}
              <div className="flex items-center gap-2">
                {session && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-meta text-muted-foreground"
                    title="Backtest-Trades erscheinen nicht im Journal"
                  >
                    <FlaskConical className="size-3.5" /> Getrennt vom Journal
                  </span>
                )}
                <Button size="sm" variant="outline" onClick={() => home()}>
                  <Plus /> Neue Session
                </Button>
                {session && (
                  <Button size="sm" variant="outline" onClick={() => setWrapUp(true)}>
                    <ClipboardCheck /> Beenden &amp; Fazit
                  </Button>
                )}
                {session && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label="Session löschen"
                    onClick={() => void deleteSession()}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            </>
          }
        />
        <div className="space-y-3 p-3">
          {saveError && (
            <p
              role="alert"
              className="rounded-lg border border-loss/50 bg-loss/10 px-3 py-2 text-meta text-loss-text"
            >
              Replay-Position nicht gespeichert: {saveError}. Die nächste Bewegung versucht es
              erneut.
            </p>
          )}
          <div className="h-[calc(100dvh-136px)] min-h-[560px] lg:h-[calc(100dvh-80px)]">
            {session ? (
              <ReplayTrainer
                // a market switch (NQ ↔ ES) needs other price data: remount at the saved head
                key={`${session.id}:${session.symbol}`}
                session={session}
                balance={report.endBalance}
                onClosed={onClosed}
                onReviewed={refreshDetail}
                onCursor={onCursor}
                onSettings={(change) => void onSettings(change)}
                onBlindChange={setBlind}
                onUnsavedChange={setUnsaved}
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border text-body text-muted-foreground">
                Session lädt…
              </div>
            )}
          </div>
          {session && (
            <StrategyReport
              session={session}
              report={report}
              trades={trades}
              playbooks={playbookData?.playbooks ?? []}
              onChanged={refreshAll}
            />
          )}
        </div>
      </div>
      {dialog}
      {session && wrapUp && (
        <WrapUpDialog
          open
          notes={session.notes}
          onClose={() => setWrapUp(false)}
          onSave={finishSession}
        />
      )}
    </>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: number }) {
  return (
    <div className="flex flex-col px-3 py-1 leading-tight">
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "font-mono text-body font-semibold tabular-nums",
          tone !== undefined ? pnlClass(tone) : "text-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
