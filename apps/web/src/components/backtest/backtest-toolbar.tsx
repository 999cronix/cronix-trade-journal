"use client";
import { memo } from "react";
import {
  Camera,
  Columns2,
  Crosshair,
  History,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  ChevronsRight,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { timeframesAbove } from "@/lib/trainer-bars";
import { tooManyIndicators } from "@/lib/backtest-practice";
import type { LevelGroups } from "@/lib/trainer-levels";
import type { StatusEntry } from "@/lib/backtest-status-log";
import type { LiveStore } from "@/hooks/use-live-store";
import { IndicatorBadge } from "./deliberate-practice-bar";
import { Live } from "./live-value";
import { Segmented, ToolbarButton } from "./panel-parts";
import {
  JumpMenu,
  LayersMenu,
  SettingsMenu,
  ShortcutsMenu,
  type LevelGroup,
} from "./toolbar-menus";

export const TFS = ["30s", "1m", "2m", "3m", "5m", "15m", "30m", "1h", "4h", "1d"];
export const SPEEDS = [0.5, 1, 2, 5, 10];
export const otherIndex = (s: string) => (s === "US100" ? "US500" : "US100");
/** SMT compares the two indices; gold has no partner. */
const hasSmt = (s: string) => s === "US100" || s === "US500";
export const labelOf = (s: string) =>
  s.replace("US100", "NQ").replace("US500", "ES").replace("XAUUSD", "XAU");
const INDEX_NAME: Record<string, string> = {
  US100: "Nasdaq 100",
  US500: "S&P 500",
  XAUUSD: "Gold",
};
export const LOCK_REASON = "Gesperrt, solange eine Position oder Order offen ist";

/** Market + timeframe | chart tools | replay controls. All state stays in the replay trainer. */
function BacktestToolbarImpl({
  contract,
  symbol,
  blind,
  ready,
  busy,
  tf,
  onTf,
  has30s,
  fine,
  smt,
  toggleSmt,
  mtf,
  setMtf,
  toggleMtf,
  sessionsOn,
  toggleSessions,
  lvlGroups,
  toggleLevel,
  layerCount,
  selectBar,
  onToggleSelectBar,
  jumpDate,
  onJumpDate,
  jumpTime,
  onJumpTime,
  onJump,
  onRandom,
  live,
  readHead,
  readAhead,
  status,
  logOpen,
  onToggleLog,
  statusLog,
  playing,
  onStepBack,
  onTogglePlay,
  onStep,
  stepOne,
  onStepOne,
  speed,
  onSpeed,
  onShot,
  screenshots,
  onScreenshots,
  singleKeys,
  onSingleKeys,
  panelOpen,
  onTogglePanel,
  onBlind,
  fibLevels,
  onFibLevel,
}: {
  contract: string;
  symbol: string;
  blind: boolean;
  ready: boolean;
  /** a position or order is open: stepping back, jumping and picking a start candle are locked */
  busy: boolean;
  tf: string;
  onTf: (tf: string) => void;
  /** a *-s30.csv exists for this market */
  has30s: boolean;
  /** the loaded window has 30s candles around the replay head */
  fine: boolean;
  smt: boolean;
  toggleSmt: () => void;
  mtf: string | null;
  setMtf: (tf: string | null) => void;
  toggleMtf: () => void;
  sessionsOn: boolean;
  toggleSessions: () => void;
  lvlGroups: LevelGroups;
  toggleLevel: (group: LevelGroup) => void;
  layerCount: number;
  selectBar: boolean;
  onToggleSelectBar: () => void;
  jumpDate: string;
  onJumpDate: (v: string) => void;
  jumpTime: string;
  onJumpTime: (v: string) => void;
  onJump: () => void;
  onRandom: () => void;
  /** signalled on every replay step; only the clock and the status line listen to it */
  live: LiveStore;
  /** replay head: time of the last revealed bar (0 = none yet) */
  readHead: () => number;
  /** candles left in the loaded window (-1 = nothing loaded) */
  readAhead: () => number;
  /** status text; when empty the line shows the lock / candles-ahead hint */
  status: string;
  logOpen: boolean;
  onToggleLog: () => void;
  statusLog: StatusEntry[];
  playing: boolean;
  onStepBack: () => void;
  onTogglePlay: () => void;
  onStep: (count: number) => void;
  stepOne: boolean;
  onStepOne: (on: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  onShot: () => void;
  screenshots: boolean;
  onScreenshots: (on: boolean) => void;
  singleKeys: boolean;
  onSingleKeys: (on: boolean) => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onBlind: (on: boolean) => void;
  fibLevels: number[];
  onFibLevel: (level: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-2 py-1.5">
      <div className="flex items-center gap-2">
        <div
          className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1"
          title={fine ? "30s-Daten" : "1m-Daten"}
        >
          <span className="text-body font-semibold">{blind ? "Blind" : contract}</span>
          {!blind && (
            <span className="text-meta text-muted-foreground">
              · {INDEX_NAME[symbol] ?? symbol}
            </span>
          )}
        </div>
        <Segmented>
          {TFS.map((t) => {
            const missing = t === "30s" && !fine;
            const button = (
              <ToolbarButton key={t} active={tf === t} disabled={missing} onClick={() => onTf(t)}>
                {t}
              </ToolbarButton>
            );
            // the wrapper carries the title: a disabled button swallows the hover (BT-10)
            return missing ? (
              <span
                key={t}
                title={
                  has30s
                    ? "30s-Daten decken diesen Zeitpunkt nicht ab"
                    : "Keine 30s-Daten: pnpm data:update --tf s30"
                }
              >
                {button}
              </span>
            ) : (
              button
            );
          })}
        </Segmented>
      </div>
      <div className="flex items-center gap-1">
        {hasSmt(symbol) && (
          <ToolbarButton
            active={smt}
            onClick={toggleSmt}
            disabled={!ready}
            title={`SMT-Divergenz: zweiter Chart mit ${labelOf(otherIndex(symbol))}`}
          >
            <Columns2 className="size-3.5" /> SMT
          </ToolbarButton>
        )}
        <ToolbarButton
          active={!!mtf}
          onClick={toggleMtf}
          disabled={!ready || timeframesAbove(tf).length === 0}
          title="Multi-TF: zweiter Chart mit größerem Zeitrahmen, zeitsynchron zum Replay (schließt SMT aus)"
        >
          <Columns2 className="size-3.5" /> Multi-TF
        </ToolbarButton>
        {mtf && (
          <Segmented>
            {timeframesAbove(tf).map((t) => (
              <ToolbarButton key={t} active={mtf === t} onClick={() => setMtf(t)}>
                {t}
              </ToolbarButton>
            ))}
          </Segmented>
        )}
        <LayersMenu
          disabled={!ready}
          sessions={sessionsOn}
          onSessions={toggleSessions}
          levels={lvlGroups}
          onLevel={toggleLevel}
        />
        {tooManyIndicators(layerCount) && <IndicatorBadge />}
        <ToolbarButton
          active={selectBar}
          onClick={onToggleSelectBar}
          disabled={!ready || busy}
          title="Startpunkt per Klick auf eine Kerze wählen (Esc bricht ab)"
        >
          <Crosshair className="size-3.5" /> Startkerze
        </ToolbarButton>
        <JumpMenu
          date={jumpDate}
          onDate={onJumpDate}
          time={jumpTime}
          onTime={onJumpTime}
          disabled={!ready}
          jumpDisabled={!ready || busy || !jumpDate}
          jumpTitle={busy ? "Erst Position/Order schließen" : "Zu diesem Zeitpunkt springen"}
          onJump={onJump}
          onRandom={onRandom}
          randomDisabled={!ready || busy}
          randomTitle="Zufälliger Handelstag – gegen Rückschau-Bias"
        />
      </div>
      <div className="ml-auto flex items-center gap-2">
        <div className="relative flex min-w-0 flex-col items-end leading-tight">
          <span className="font-mono text-meta tabular-nums text-foreground">
            <Live store={live} read={readHead}>
              {(at) => {
                const head = at ? new Date(at) : null;
                return head
                  ? blind
                    ? head.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
                    : head.toLocaleString("de-DE", {
                        weekday: "short",
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                  : "";
              }}
            </Live>
          </span>
          <span className="flex items-center gap-1">
            <span
              className="max-w-52 truncate text-meta text-muted-foreground"
              title={status || undefined}
            >
              <Live store={live} read={readAhead}>
                {(ahead) =>
                  status ||
                  (busy
                    ? `← ${LOCK_REASON.toLowerCase()}`
                    : ready && ahead >= 0
                      ? `${ahead} Kerzen voraus`
                      : "")
                }
              </Live>
            </span>
            <button
              type="button"
              aria-label="Meldungsverlauf"
              aria-expanded={logOpen}
              title="Letzte Meldungen"
              onClick={onToggleLog}
              className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <History className="size-3" />
            </button>
          </span>
          {/* announced to screen readers; the time and the candle counter are not */}
          <span className="sr-only" role="status" aria-live="polite">
            {status}
          </span>
          {logOpen && (
            <ul
              aria-label="Meldungsverlauf"
              className="absolute right-0 top-full z-30 mt-1 w-72 space-y-1 rounded-lg border bg-popover p-2 text-meta shadow-md"
            >
              {statusLog.length === 0 && (
                <li className="text-muted-foreground">Noch keine Meldungen.</li>
              )}
              {statusLog.map((entry) => (
                <li key={`${entry.at}-${entry.text}`} className="flex gap-2">
                  <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                    {new Date(entry.at).toLocaleTimeString("de-DE")}
                  </span>
                  <span className="min-w-0 break-words">{entry.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-muted/50 p-0.5">
          {/* the wrapper carries the title: a disabled button swallows the hover (BT-10) */}
          <span title={busy ? `Zurück: ${LOCK_REASON}` : "Eine Kerze zurück (←)"}>
            <ToolbarButton
              onClick={onStepBack}
              disabled={!ready || busy}
              aria-label="Eine Kerze zurück"
            >
              <SkipBack className="size-3.5" />
            </ToolbarButton>
          </span>
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!ready}
            title="Play/Pause (Leertaste)"
            aria-label={playing ? "Pause" : "Play"}
            className="inline-flex h-7 w-9 items-center justify-center rounded-md border-2 border-[var(--focus)] bg-[var(--selected-bg)] text-foreground transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>
          <ToolbarButton
            onClick={() => onStep(1)}
            disabled={!ready}
            title="Eine Kerze vor (→)"
            aria-label="Eine Kerze vor"
          >
            <SkipForward className="size-3.5" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => onStep(10)}
            disabled={!ready}
            title="10 Kerzen vor"
            aria-label="10 Kerzen vor"
          >
            <ChevronsRight className="size-3.5" />
          </ToolbarButton>
          <ToolbarButton
            active={stepOne}
            onClick={() => onStepOne(!stepOne)}
            title={
              stepOne
                ? "Schritt: 1 Minute, unabhängig vom Timeframe (klicken für ganze Kerze)"
                : "Schritt: eine ganze Kerze des Timeframes (klicken für 1 Minute)"
            }
          >
            {stepOne ? "1m-Schritt" : "Kerzen-Schritt"}
          </ToolbarButton>
        </div>
        <Segmented>
          {SPEEDS.map((s) => (
            <ToolbarButton
              key={s}
              active={speed === s}
              onClick={() => onSpeed(s)}
              title={`Replay-Geschwindigkeit ${s}×`}
            >
              {s}×
            </ToolbarButton>
          ))}
        </Segmented>
        <ToolbarButton
          onClick={onShot}
          disabled={!ready}
          title="Chart-Screenshot speichern (P)"
          aria-label="Chart-Screenshot speichern"
        >
          <Camera className="size-3.5" />
        </ToolbarButton>
        <ToolbarButton
          active={!panelOpen}
          onClick={onTogglePanel}
          title={panelOpen ? "Handels-Panel ausblenden" : "Handels-Panel einblenden"}
          aria-label={panelOpen ? "Handels-Panel ausblenden" : "Handels-Panel einblenden"}
        >
          {panelOpen ? (
            <PanelRightClose className="size-3.5" />
          ) : (
            <PanelRightOpen className="size-3.5" />
          )}
        </ToolbarButton>
        <ShortcutsMenu />
        <SettingsMenu
          screenshots={screenshots}
          onScreenshots={onScreenshots}
          singleKeys={singleKeys}
          onSingleKeys={onSingleKeys}
          blind={blind}
          onBlind={onBlind}
          fibLevels={fibLevels}
          onFibLevel={onFibLevel}
        />
      </div>
    </div>
  );
}

/** Memoised: with stable handler props it only renders when something it shows has changed. */
export const BacktestToolbar = memo(BacktestToolbarImpl);
