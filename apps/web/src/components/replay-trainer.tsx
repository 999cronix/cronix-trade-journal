"use client";
import { dataUrlToBlob } from "@/lib/data-url";
import { memo, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Settings2, Trash2 } from "lucide-react";
import {
  aggregateUpTo,
  barDuration,
  barsPerStep,
  chartBars,
  revealedCount,
  type Bar,
  TF_MS,
  TF_PERIOD,
  timeframesAbove,
  chartWithinCursor,
} from "@/lib/trainer-bars";
import { computeLevels, NO_LEVELS, type LevelGroups } from "@/lib/trainer-levels";
import {
  averageExit,
  breakEvenStop,
  costPerUnit,
  CONTRACTS,
  contractsForLeverage,
  contractsForRisk,
  fillPrice,
  floorStep,
  roundTick,
  splitTargets,
  walkLadder,
  type Direction,
  type ExitReason,
  type OrderType,
} from "@/lib/backtest";
import { applySlippage } from "@/lib/backtest-engine";
import { affordability } from "@/lib/backtest-sizing";
import {
  isRepeatedToggle,
  isSingleCharacterKey,
  isTypingTarget,
  shortcutAction,
} from "@/lib/backtest-keys";
import {
  BLIND_KEY,
  FIB_DEFAULT,
  FIB_WRONG_WAY_HINT,
  fibWrongWay,
  parseFibLevels,
  undoApplies,
} from "@/lib/backtest-practice";
import { snapAngle } from "@/lib/backtest-snap";
import { pushStatus, type StatusEntry } from "@/lib/backtest-status-log";
import { useReplayPlayback } from "@/hooks/use-replay-playback";
import { createLiveStore, useStableHandlers } from "@/hooks/use-live-store";
import { hasUnsavedTrade } from "@/hooks/use-leave-guard";
import { chartDescription, chartLabel } from "./backtest/chart-a11y";
import { useConfirm } from "@/components/ui/use-confirm";
import { cn } from "@/lib/utils";
import { postJson, useApi } from "@/lib/use-api";
import { Input } from "@/components/ui/input";
import {
  applyChartTheme,
  C_LINE,
  CHART,
  DRAW_COLORS,
  INTERNAL_OVERLAYS,
  registerDrawings,
  registerLevels,
  registerSessions,
  registerPositionBox,
  registerTargetLine,
  setFibLevels,
  setHtfLevels,
} from "./backtest/chart-overlays";
import { PracticeBanner } from "./backtest/deliberate-practice-bar";
import { drawingsKey, storeDrawings } from "./backtest/drawings";
import { dropDrawingsAfter } from "@/lib/trainer-drawings";
import { createTimerBag } from "@/lib/timer-bag";
import { DrawingSettings, type EditedDrawing } from "./backtest/drawing-settings";
import {
  AREA_OVERLAYS,
  builtInStyles,
  CAN_TEXT,
  DEFAULT_STYLE,
  SELF_COLORED,
  styleOf,
  toolById,
  type DrawStyle,
  type ToolDef,
} from "./backtest/drawing-tools";
import { Field, fmtPx, num, Segmented, ToolbarButton } from "./backtest/panel-parts";
import { OrderSideToggle, OrderTicketPanel } from "./backtest/order-ticket-panel";
import { Live } from "./backtest/live-value";
import { BacktestToolbar, labelOf, LOCK_REASON, otherIndex } from "./backtest/backtest-toolbar";
import { CapitalNotice } from "./backtest/capital-notice";
import { TargetLadder } from "./backtest/target-ladder";
import { ToolStrip, type MagnetMode } from "./backtest/tool-strip";
import { UndoBanner } from "@/components/ui/undo-banner";
import { activeLayerCount } from "./backtest/toolbar-menus";
import type {
  BacktestSession,
  ClosedTradeInput,
  LastTrade,
  Pending,
  Pos,
  Target,
} from "./backtest/types";
import {
  LastTradeReview,
  OpenPositionPanel,
  orderLabel,
  PendingOrderPanel,
} from "./backtest/positions-and-history-panel";
import { useMoney } from "@/lib/use-money";
import { MonetaryField, usePrivacy } from "@/components/privacy";

const FORWARD_DAYS = 6; // replay window ahead of the head; extended automatically at its end
const CTX_DAYS = 90; // history behind the head — enough for 1d candles and HTF levels
const BAR_SPACE = 6;
const DAY = 86_400_000;
const RIGHT_PAD = 200; // space right of the last candle; constant, so closing a trade never shifts the view
const SNAP_OVERLAYS = new Set(["trendline", "arrow", "straightLine", "rayLine", "segment"]);

// user drawings saved per session: name, points and their whole look (extendData)
type SavedDrawing = { name: string; points?: unknown; extendData?: unknown };

const tp1Of = (x: { targets: Target[] }) => x.targets[0]?.price ?? null;

/** Blind mode on a chart: no dates on the time axis, the crosshair or the candle tooltip. */
function blindStyle(chart: ReturnType<typeof import("klinecharts").init> | null, blind: boolean) {
  const legend = ["open", "high", "low", "close", "volume"].map((k) => ({
    title: k,
    value: `{${k}}`,
  }));
  chart?.setStyles({
    xAxis: { tickText: { show: !blind } },
    crosshair: { vertical: { text: { show: !blind } } },
    // the candle tooltip's first line is the date: blind mode drops it, normal mode restores it
    candle: {
      tooltip: {
        // the title carries the contract ("US100 · 5m"): blind mode shows a neutral name
        title: { template: blind ? "Chart · {period}" : "{ticker} · {period}" },
        legend: {
          template: blind ? legend : [{ title: "time", value: "{time}" }, ...legend],
        },
      },
    },
  });
}

/** first index in the (time-sorted) raw bars with timestamp > ts */
function firstAfter(bars: Bar[], ts: number) {
  let lo = 0,
    hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.timestamp <= ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Time of the candle behind an onCandleBarClick event (the shape differs by chart version). */
function candleTime(data: unknown): number | null {
  const d = data as { data?: { current?: { timestamp?: number }; timestamp?: number } } | null;
  const ts = d?.data?.current?.timestamp ?? d?.data?.timestamp;
  return typeof ts === "number" ? ts : null;
}

/** What the account panel can change in a session (PATCH /api/backtest/sessions/:id). */
export type SessionSettingsChange = Partial<
  Pick<
    BacktestSession,
    | "contract"
    | "startBalance"
    | "leverage"
    | "riskPct"
    | "fillModel"
    | "feeBps"
    | "makerFeeBps"
    | "slippageTicks"
  >
>;

export function ReplayTrainer({
  session,
  balance,
  onClosed,
  onReviewed,
  onCursor,
  onSettings,
  onBlindChange,
  onUnsavedChange,
}: {
  session: BacktestSession;
  /** Current session equity — risk sizing uses it, like a real account. */
  balance: number;
  /** Persists the closed trade and resolves to its id. */
  onClosed: (trade: ClosedTradeInput) => Promise<{ id: string; pnl: number; r: number }>;
  onReviewed: () => void;
  onCursor: (cursorAt: number, timeframe: string) => void;
  /** Tells the page header to hide the session name while blind mode is on. */
  onBlindChange?: (blind: boolean) => void;
  /** True while leaving would lose something: open order/position or a trade not stored yet. */
  onUnsavedChange?: (unsaved: boolean) => void;
  /** Saves contract / capital / leverage / risk changes made in the panel. */
  onSettings: (change: SessionSettingsChange) => void;
}) {
  const format = useMoney();
  const privacy = usePrivacy();
  // chart overlays are built from callbacks bound at mount, so they read the ref
  const privacyRef = useRef(privacy);
  privacyRef.current = privacy;
  const symbol = session.symbol;
  const spec = CONTRACTS[session.contract];
  const rt = (price: number) => roundTick(price, spec.tick);
  /** Realistic fill model: taker fills (market/stop entry, stop and manual exits) slip. */
  const slip = (price: number, buying: boolean) =>
    session.fillModel === "realistic" && (session.slippageTicks ?? 0) > 0
      ? applySlippage(price, buying, {
          tick: spec.tick,
          pointValue: spec.pointValue,
          takerFeeBps: 0,
          makerFeeBps: 0,
          slippageTicks: session.slippageTicks ?? 0,
        })
      : price;
  const boxRef = useRef<HTMLDivElement>(null);
  const kcRef = useRef<typeof import("klinecharts") | null>(null);
  const chartRef = useRef<ReturnType<typeof import("klinecharts").init> | null>(null);
  const rawRef = useRef<Bar[]>([]); // full loaded window (1m / 30s, incl. hidden future)
  const fineRef = useRef<number | null>(null); // from here on the window is 30s candles
  const has30sRef = useRef(false);
  const tfBarsRef = useRef<Bar[]>([]); // exactly the on-screen bars
  const shownRef = useRef(0); // how many raw bars are revealed
  const cursorRef = useRef(0); // timestamp of the last revealed raw bar (replay head)
  const tfRef = useRef(session.timeframe in TF_MS ? session.timeframe : "5m");
  const selRef = useRef<string | null>(null);
  const loadingRef = useRef(false);
  // setTimeout(0) callbacks of this view; dropped on unmount so none touches a disposed chart
  const [timers] = useState(createTimerBag);
  // candle requests in flight; leaving the page cancels them (BT-65)
  const abortRef = useRef(new AbortController());
  useEffect(() => {
    abortRef.current = new AbortController(); // a StrictMode remount gets a fresh one
    return () => {
      timers.clear();
      abortRef.current.abort();
    };
  }, [timers]);

  // SMT compare chart: the other index, same replay head, view only
  const box2Ref = useRef<HTMLDivElement>(null);
  const chart2Ref = useRef<ReturnType<typeof import("klinecharts").init> | null>(null);
  const raw2Ref = useRef<Bar[]>([]);
  const fine2Ref = useRef<number | null>(null);
  const tf2BarsRef = useRef<Bar[]>([]);
  // zoom and scroll offset of the second chart, kept while it is switched off and on again
  const view2Ref = useRef<{ space: number; offset: number } | null>(null);

  // trading state lives in refs (read by chart callbacks); `bump` re-renders the panel
  const orderRef = useRef<Pending | null>(null);
  const posRef = useRef<Pos | null>(null);
  const excRef = useRef({ mfe: 0, mae: 0 });
  const boxIdRef = useRef<string | null>(null);
  const boxSelRef = useRef(false);
  const boxWidthRef = useRef(14);
  const targetIdsRef = useRef<string[]>([]); // TP2 / TP3 lines
  const asideRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);

  const [tf, setTf] = useState(tfRef.current);
  const [smt, setSmt] = useState(false);
  // Multi-TF: the SAME symbol on a larger timeframe in the second chart (excludes SMT)
  const [mtf, setMtf] = useState<string | null>(null);
  const mtfRef = useRef<string | null>(null);
  mtfRef.current = mtf;
  const second = smt ? "smt" : mtf ? "mtf" : null;
  const [speed, setSpeed] = useState(1);
  const [ready, setReady] = useState(false);
  const [status, setStatusText] = useState("Lädt…");
  // the last messages stay checkable after the next one replaces the line (BT-09)
  const [statusLog, setStatusLog] = useState<StatusEntry[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const setStatus = (text: string) => {
    setStatusText(text);
    setStatusLog((log) => pushStatus(log, text, Date.now()));
  };
  const { ask, dialog: confirmDialog } = useConfirm();
  const [lvlGroups, setLvlGroups] = useState<LevelGroups>(NO_LEVELS);
  const lvlRef = useRef<LevelGroups>(NO_LEVELS);
  lvlRef.current = lvlGroups;
  const [jumpDate, setJumpDate] = useState("");
  const [jumpTime, setJumpTime] = useState("15:00");
  // session high/low lines, on unless the trader switched them off
  const [sessionsOn, setSessionsOn] = useState(() => {
    try {
      return localStorage.getItem("trainer:sessions") !== "off";
    } catch {
      return true;
    }
  });
  const [armed, setArmed] = useState<Direction | null>(null);
  const armRef = useRef<Direction | null>(null);
  const [, setTick] = useState(0);
  // A replay step only publishes here: the clock, candle counter, live price and open result
  // listen (<Live>) and render themselves; the rest of the tree stays untouched.
  const [live] = useState(createLiveStore);
  const chartDescId = useId();
  // `bump` re-renders the whole panel: for user actions and anything that changes its structure.
  // It publishes too, because the memoised toolbar does not re-render for the parent's sake alone.
  const bump = () => {
    setTick((t) => t + 1);
    live.publish();
  };
  /** What decides which panel is shown (order / position / filled targets). */
  const structureKey = () =>
    `${orderRef.current ? 1 : 0}${posRef.current ? 1 : 0}${posRef.current?.targets.filter((t) => t.filled).length ?? 0}`;

  // drawing style + selection
  const [lineColor, setLineColor] = useState(C_LINE);
  const [lineWidth, setLineWidth] = useState(1);
  const styleRef = useRef({ color: C_LINE, width: 1 });
  styleRef.current = { color: lineColor, width: lineWidth };
  const [selInfo, setSelInfo] = useState<{ id: string; name: string; text: string } | null>(null);
  const [showStyle, setShowStyle] = useState(false);
  // TradingView toolbar switches (magnet and keep-drawing are remembered per browser)
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const drawingIdRef = useRef<string | null>(null);
  const shiftRef = useRef(false); // Shift held: lines snap to 0°/45°/90°
  const [magnet, setMagnet] = useState<MagnetMode>("normal");
  const [stay, setStay] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const switchesRef = useRef({ magnet, stay, locked, hidden });
  switchesRef.current = { magnet, stay, locked, hidden };
  // undo / redo over snapshots of all drawings
  const histRef = useRef({ past: [] as string[], future: [] as string[], current: "[]" });
  const restoringRef = useRef(false);
  const [histSize, setHistSize] = useState({ undo: 0, redo: 0 });
  const [editing, setEditing] = useState<{
    drawing: EditedDrawing;
    tab?: "style" | "text" | "coords";
    original: EditedDrawing;
  } | null>(null);
  // a text note being typed right on the chart (TradingView style)
  const [typing, setTyping] = useState<{
    id: string;
    x: number;
    y: number;
    text: string;
    color: string;
    size: number;
    fresh: boolean;
  } | null>(null);

  // order ticket
  const [side, setSide] = useState<Direction>("LONG");
  const [otype, setOtype] = useState<OrderType>("market");
  const otypeRef = useRef(otype);
  otypeRef.current = otype;
  const [priceIn, setPriceIn] = useState("");
  const [slIn, setSlIn] = useState("");
  const [tpIn, setTpIn] = useState("");
  // the ticket's take-profit ladder: TP1 above, TP2 / TP3 added on demand, each with a share
  const [tp1Pct, setTp1Pct] = useState("100");
  const [extraTps, setExtraTps] = useState<{ price: string; pct: string }[]>([]);
  const [ladderErr, setLadderErr] = useState("");
  const [sizeErr, setSizeErr] = useState("");
  const [qtyIn, setQtyIn] = useState(""); // "" = auto from risk %
  const [bias, setBias] = useState("");
  const [why, setWhy] = useState("");
  const [biasOpen, setBiasOpen] = useState(false);
  const [screenshots, setScreenshots] = useState(true);
  // B / S / P / Space can be switched off (WCAG 2.1.4); on by default
  const [singleKeys, setSingleKeys] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true); // BT-49: the trading panel can be hidden

  // review of the last closed trade
  const [last, setLast] = useState<LastTrade | null>(null);
  const EMPTY_REVIEW = {
    playbookId: "",
    mistakes: "",
    learnings: "",
    thoughts: "",
    emotion: null as string | null,
    followedPlan: null as boolean | null,
  };
  const [review, setReview] = useState(EMPTY_REVIEW);
  const [critique, setCritique] = useState<{
    text: string;
    sources: { id: string; title: string }[];
  } | null>(null);
  const [critiqueBusy, setCritiqueBusy] = useState(false);
  const { data: playbookData } = useApi<{ playbooks: { id: string; name: string }[] }>(
    "/api/playbooks",
  );

  const latest = useRef({ balance, session, onClosed, onCursor, screenshots });
  latest.current = { balance, session, onClosed, onCursor, screenshots };

  // deliberate practice: setup/trigger tag, fib set + hint, blind mode, 1m step, select-bar, undo
  const [setupTag, setSetupTag] = useState("");
  const [trigger, setTrigger] = useState("");
  const practiceRef = useRef({ setup: "", trigger: "" });
  practiceRef.current = { setup: setupTag, trigger };
  const [fibLevels, setFibLevelState] = useState<number[]>(FIB_DEFAULT);
  const [fibHint, setFibHint] = useState("");
  const { data: appSettings } = useApi<{ backtestFibLevels?: number[] }>("/api/settings");
  const [blind, setBlind] = useState(() => {
    try {
      return localStorage.getItem(BLIND_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [stepOne, setStepOne] = useState(false); // step in 1m whatever the chart timeframe
  const stepOneRef = useRef(false);
  stepOneRef.current = stepOne;
  const [selectBar, setSelectBar] = useState(false);
  const selectBarRef = useRef(false);
  selectBarRef.current = selectBar;
  const sideRef = useRef<Direction>("LONG");
  sideRef.current = side;
  const [tradeUndo, setTradeUndo] = useState<{
    id: number;
    message: string;
    at: number;
    run: () => void;
  } | null>(null);
  const offerUndo = (message: string, run: () => void, at = cursorRef.current) =>
    setTradeUndo({ id: Date.now(), message, at, run });
  function saveScreenshots(v: boolean) {
    setScreenshots(v);
    try {
      localStorage.setItem("backtest:screenshots", v ? "1" : "0");
    } catch {
      /* optional */
    }
  }

  function savePref(key: string, on: boolean) {
    try {
      localStorage.setItem(key, on ? "1" : "0");
    } catch {
      /* optional */
    }
  }
  function saveSingleKeys(on: boolean) {
    setSingleKeys(on);
    savePref("trainer:singlekeys", on);
  }
  function savePanelOpen(on: boolean) {
    setPanelOpen(on);
    savePref("trainer:panel", on);
  }
  function saveBlind(on: boolean) {
    setBlind(on);
    savePref(BLIND_KEY, on);
  }
  function saveStepOne(on: boolean) {
    setStepOne(on);
    savePref("backtest:step1m", on);
  }

  // fib level set: loaded from the settings, switched per level, drawn by the fib overlay
  useEffect(() => {
    if (appSettings?.backtestFibLevels)
      setFibLevelState(parseFibLevels(appSettings.backtestFibLevels));
  }, [appSettings]);
  useEffect(() => {
    setFibLevels(fibLevels);
    chartRef.current?.resetData();
  }, [fibLevels]);
  function toggleFibLevel(level: number) {
    const next = parseFibLevels(
      fibLevels.includes(level) ? fibLevels.filter((v) => v !== level) : [...fibLevels, level],
    );
    setFibLevelState(next);
    void postJson("/api/settings", { backtestFibLevels: next }, "PATCH").catch(() => {});
  }

  // blind mode: no dates on the time axis or the crosshair
  useEffect(() => {
    blindStyle(chartRef.current, blind);
    blindStyle(chart2Ref.current, blind);
  }, [blind, ready]);
  useEffect(() => {
    onBlindChange?.(blind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blind]);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("trainer:linestyle") || "{}");
      if (s.color) setLineColor(s.color);
      if (s.width) setLineWidth(s.width);
      const t = JSON.parse(localStorage.getItem("trainer:tools") || "{}");
      if (t.magnet) setMagnet(t.magnet);
      if (t.stay) setStay(true);
      setScreenshots(localStorage.getItem("backtest:screenshots") !== "0");
      setStepOne(localStorage.getItem("backtest:step1m") === "1");
      setSingleKeys(localStorage.getItem("trainer:singlekeys") !== "0");
      setPanelOpen(localStorage.getItem("trainer:panel") !== "0");
    } catch {
      /* storage optional */
    }
  }, []);
  function saveLineStyle(color: string, width: number) {
    setLineColor(color);
    setLineWidth(width);
    try {
      localStorage.setItem("trainer:linestyle", JSON.stringify({ color, width }));
    } catch {
      /* storage optional */
    }
  }

  function saveToolPrefs(change: Partial<{ magnet: MagnetMode; stay: boolean }>) {
    try {
      const cur = JSON.parse(localStorage.getItem("trainer:tools") || "{}");
      localStorage.setItem("trainer:tools", JSON.stringify({ ...cur, ...change }));
    } catch {
      /* storage optional */
    }
  }

  // ── replay core ─────────────────────────────────────────────────────
  /** length of the raw candles around the replay head */
  const baseMs = () => barDuration(cursorRef.current, fineRef.current);
  const perStep = () => barsPerStep(tfRef.current, stepOneRef.current, baseMs());
  const lastPrice = () => rawRef.current[shownRef.current - 1]?.close ?? 0;
  const busy = () => !!orderRef.current || !!posRef.current;

  // The chart shows ONLY the revealed raw bars, aggregated to the timeframe:
  // every TF agrees, and the last candle closes exactly at the replay head.
  const rebuild = useCallback(() => {
    tfBarsRef.current = chartBars(
      rawRef.current.slice(0, shownRef.current),
      tfRef.current,
      fineRef.current,
    );
    return tfBarsRef.current;
  }, []);

  const refreshLevels = () =>
    setHtfLevels(computeLevels(rawRef.current, cursorRef.current, lvlRef.current));

  function sync2() {
    const chart = chart2Ref.current;
    if (!chart) return;
    // Multi-TF reuses the main chart's raw bars; the cut at the cursor (BT-89) is in aggregateUpTo
    // the other market may have coarser data: only its candles closed by the head (BT-89)
    const headEnd = cursorRef.current + baseMs();
    tf2BarsRef.current = mtfRef.current
      ? aggregateUpTo(rawRef.current, cursorRef.current, mtfRef.current, baseMs())
      : chartBars(
          raw2Ref.current.slice(0, revealedCount(raw2Ref.current, headEnd, fine2Ref.current)),
          tfRef.current,
          fine2Ref.current,
        );
    chart.resetData();
  }

  function applyShown(rawCount: number) {
    const raw = rawRef.current;
    const prevCursor = cursorRef.current;
    const prevShown = shownRef.current;
    const prevPrice = lastPrice();
    setTradeUndo(null); // the replay moved: an undo would no longer match the situation
    shownRef.current = Math.max(1, Math.min(rawCount, raw.length));
    // a market ticket keeps its SL/TP distance while the price moves (like TradingView)
    const delta = lastPrice() - prevPrice;
    if (delta && !busy() && otypeRef.current === "market") {
      const shift = (v: string) => (num(v) > 0 ? fmtPx(rt(num(v) + delta)) : v);
      setSlIn(shift);
      setTpIn(shift);
      setExtraTps((rows) => rows.map((r) => ({ ...r, price: shift(r.price) })));
    }
    cursorRef.current = raw[shownRef.current - 1]?.timestamp ?? cursorRef.current;
    refreshLevels();
    // the view follows the newest candle only while it is at the live edge; someone who
    // scrolled back to study the chart is not pulled away on every step
    const edge = (c: typeof chartRef.current) => {
      if (!c) return true;
      const n = c.getDataList().length;
      return n === 0 || c.getVisibleRange().realTo >= n - 2;
    };
    const follow1 = edge(chartRef.current);
    const follow2 = edge(chart2Ref.current);
    chartRef.current?.resetData();
    timers.later(() => {
      const structureBefore = structureKey();
      evaluate(); // after the new candles are on the chart (box anchor + exit screenshot)
      if (follow1) chartRef.current?.scrollToRealTime?.();
      if (follow2) chart2Ref.current?.scrollToRealTime?.();
      syncBox();
      sync2();
      // a fill or a target hit swaps the panel; a plain step only moves the live values
      if (structureKey() !== structureBefore) bump();
      else live.publish();
      const adv = shownRef.current - prevShown;
      const gap = adv > 0 && cursorRef.current - prevCursor > adv * baseMs() * 2;
      setStatus(gap ? "Wochenend-/Sessionlücke übersprungen" : "");
    }, 0);
    latest.current.onCursor(cursorRef.current, tfRef.current);
  }

  /** Load a replay window around `anchor`. `keep` = extend in place (open trade survives). */
  async function load(anchor: number, keep = false) {
    const chart = chartRef.current;
    if (!chart || loadingRef.current) return;
    loadingRef.current = true;
    if (!keep) {
      stopPlay();
      orderRef.current = null;
      posRef.current = null;
      clearBox();
    }
    setStatus("Lädt…");
    try {
      const to = anchor + FORWARD_DAYS * DAY;
      const r = await fetch(
        `/api/replay?symbol=${symbol}&to=${to}&days=${CTX_DAYS + FORWARD_DAYS}&head=${anchor}`,
        { signal: abortRef.current.signal },
      );
      const d = await r.json();
      if (!d.ok || !d.bars?.length) {
        setStatus("Keine Kursdaten für diesen Zeitraum.");
        return;
      }
      const headEnd = cursorRef.current + baseMs(); // of the window being replaced
      fineRef.current = d.fineFrom ?? null;
      has30sRef.current = !!d.has30s;
      const no30s = tfRef.current === "30s" && fineRef.current === null;
      if (no30s) {
        tfRef.current = "1m";
        setTf("1m");
        if (mtfRef.current && !timeframesAbove("1m").includes(mtfRef.current)) setMtf(null);
      }
      rawRef.current = (d.bars as number[][]).map((b) => ({
        timestamp: b[0]!,
        open: b[1]!,
        high: b[2]!,
        low: b[3]!,
        close: b[4]!,
        volume: b[5]!,
      }));
      const n = keep
        ? revealedCount(rawRef.current, headEnd, fineRef.current)
        : firstAfter(rawRef.current, anchor);
      if (keep && n >= rawRef.current.length) {
        setStatus("Ende der Kursdaten erreicht.");
        stopPlay();
      }
      shownRef.current = Math.max(1, n);
      const prevHead = cursorRef.current;
      cursorRef.current = rawRef.current[shownRef.current - 1]!.timestamp;
      refreshLevels();
      chart.setSymbol({ ticker: symbol, pricePrecision: 2, volumePrecision: 0 });
      chart.setPeriod(TF_PERIOD[tfRef.current]!);
      chart.resetData();
      chart.setBarSpace(BAR_SPACE);
      chart.setOffsetRightDistance?.(RIGHT_PAD);
      timers.later(() => {
        chart.scrollToRealTime?.();
        // a jump back in time must not bring back drawings made after the new head (BT-89)
        if (!keep) restoreDrawings(cursorRef.current < prevHead ? cursorRef.current : undefined);
        drawBox();
        bump();
      }, 0);
      if (second) load2();
      setReady(true);
      const h = new Date(cursorRef.current);
      setJumpDate(
        `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`,
      );
      if (no30s) setStatus("30s-Daten decken diesen Zeitpunkt nicht ab – Zeitrahmen 1m.");
      else if (!keep) setStatus("");
      latest.current.onCursor(cursorRef.current, tfRef.current);
    } catch {
      if (abortRef.current.signal.aborted) return; // the page was left: nothing to report
      setStatus("Kursdaten konnten nicht geladen werden.");
    } finally {
      loadingRef.current = false;
    }
  }

  function applyView2(chart: NonNullable<typeof chart2Ref.current>) {
    const view = view2Ref.current;
    chart.setBarSpace(view?.space ?? BAR_SPACE);
    if (view) chart.setOffsetRightDistance?.(view.offset);
  }

  function load2() {
    const chart = chart2Ref.current;
    if (!chart) return;
    if (mtfRef.current) {
      chart.setSymbol({ ticker: symbol, pricePrecision: 2, volumePrecision: 0 });
      chart.setPeriod(TF_PERIOD[mtfRef.current]!);
      sync2();
      applyView2(chart);
      return;
    }
    const other = otherIndex(symbol);
    const to = cursorRef.current + FORWARD_DAYS * DAY;
    const query = `to=${to}&days=${CTX_DAYS + FORWARD_DAYS}&head=${cursorRef.current}`;
    fetch(`/api/replay?symbol=${other}&${query}`, {
      signal: abortRef.current.signal,
    })
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok || !d.bars?.length) return;
        fine2Ref.current = d.fineFrom ?? null;
        raw2Ref.current = (d.bars as number[][]).map((b) => ({
          timestamp: b[0]!,
          open: b[1]!,
          high: b[2]!,
          low: b[3]!,
          close: b[4]!,
          volume: b[5]!,
        }));
        chart.setSymbol({ ticker: other, pricePrecision: 2, volumePrecision: 0 });
        chart.setPeriod(TF_PERIOD[tfRef.current]!);
        sync2();
        applyView2(chart);
      })
      .catch(() => {});
  }

  function step(count = 1) {
    if (!chartRef.current || loadingRef.current) return;
    if (shownRef.current >= rawRef.current.length) {
      void load(cursorRef.current, true); // roll the window forward
      return;
    }
    applyShown(shownRef.current + count * perStep());
  }
  function stepBack() {
    if (!chartRef.current) return;
    if (busy()) {
      setStatus(`Rückwärts ${LOCK_REASON.toLowerCase()}`);
      return;
    }
    stopPlay();
    applyShown(shownRef.current - perStep());
  }
  const {
    playing,
    isRunning,
    start: startPlay,
    stop: stopPlay,
    toggle: togglePlay,
  } = useReplayPlayback(() => step(1), speed);

  function pickTf(next: string) {
    setTf(next);
    tfRef.current = next;
    const chart = chartRef.current;
    if (chart && ready) {
      chart.setPeriod(TF_PERIOD[next]!);
      chart.resetData();
      timers.later(() => {
        chart.scrollToRealTime?.();
        syncBox();
        sync2();
        bump();
      }, 0);
      latest.current.onCursor(cursorRef.current, next);
    }
    if (mtfRef.current && !timeframesAbove(next).includes(mtfRef.current)) setMtf(null);
    else if (!mtfRef.current) chart2Ref.current?.setPeriod(TF_PERIOD[next]!);
  }

  function toggleMtf() {
    if (mtf) return setMtf(null);
    const above = timeframesAbove(tfRef.current);
    const first = above.includes("1h") ? "1h" : above[0];
    if (!first) return;
    setSmt(false);
    setMtf(first);
  }

  async function jumpTo(anchor: number) {
    if (busy()) {
      setStatus(`Springen ${LOCK_REASON.toLowerCase()}`);
      return;
    }
    // a new day starts with a clean chart; drawings of the old day are only removed after asking
    if (new Date(anchor).toDateString() !== new Date(cursorRef.current).toDateString()) {
      if (
        histRef.current.current !== "[]" &&
        !(await ask({
          title: "Zeichnungen dieses Tages löschen?",
          description:
            "Der Sprung wechselt den Tag. Die Zeichnungen des alten Tages gehen verloren.",
          confirm: "Springen und löschen",
          cancel: "Abbrechen",
        }))
      )
        return;
      if (busy()) return; // an order was placed while the question was open
      clearDrawings();
    } else wipeOverlays();
    void load(anchor);
  }
  const jumpRef = useRef(jumpTo);
  jumpRef.current = jumpTo;
  function toggleSelectBar() {
    if (busy()) return;
    const next = !selectBarRef.current;
    setSelectBar(next);
    setStatus(next ? "Klicke eine Kerze: dort startet der Replay (Esc bricht ab)" : "");
  }
  /** Chart screenshot on demand, saved as a JPEG file. */
  function takeShot() {
    try {
      const url = chartRef.current?.getConvertPictureUrl(true, "jpeg", CHART.bg);
      if (!url) return;
      const a = document.createElement("a");
      a.href = url;
      a.download = `backtest-${session.contract}-${cursorRef.current}.jpg`;
      a.click();
      setStatus("Screenshot gespeichert");
    } catch {
      setStatus("Screenshot fehlgeschlagen.");
    }
  }
  async function jumpRandom() {
    if (busy()) return;
    try {
      const d = await (await fetch(`/api/replay?symbol=${symbol}`)).json();
      if (!(d.from < d.to)) return;
      // a random weekday at the chosen time of day, with room behind it for context
      const from = d.from + 30 * DAY;
      const to = d.to - 2 * DAY;
      const day = new Date(from + Math.random() * Math.max(0, to - from));
      while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() + 1);
      const [hh = 15, mm = 30] = jumpTime.split(":").map(Number);
      day.setHours(hh, mm, 0, 0);
      jumpTo(day.getTime());
    } catch {
      setStatus("Datenbereich nicht verfügbar.");
    }
  }

  // ── chart setup ─────────────────────────────────────────────────────
  useEffect(() => {
    let disposed = false;
    import("klinecharts").then((kc) => {
      if (disposed || !boxRef.current) return;
      kcRef.current = kc;
      registerDrawings(kc);
      registerPositionBox(kc);
      registerTargetLine(kc);
      const chart = kc.init(boxRef.current);
      chartRef.current = chart;
      if (!chart) return;
      applyChartTheme(chart);
      // "Select bar": a click on a candle sets the replay head there (TradingView style)
      chart.subscribeAction("onCandleBarClick", (data) => {
        if (!selectBarRef.current) return;
        const ts = candleTime(data);
        if (!ts) return;
        selectBarRef.current = false;
        setSelectBar(false);
        jumpRef.current(ts);
      });
      chart.setDataLoader({
        // no filler bars across closed-market breaks: like TradingView, the next session's
        // candle follows directly and the gap shows vertically in price
        getBars: ({ callback }) => callback(rebuild(), false),
        subscribeBar: () => {},
        unsubscribeBar: () => {},
      });
      chart.setSymbol({ ticker: symbol, pricePrecision: 2, volumePrecision: 0 });
      chart.setPeriod(TF_PERIOD[tfRef.current]!);
      void load(session.cursorAt ?? session.startAt);
    });
    const el = boxRef.current;
    return () => {
      disposed = true;
      if (el) kcRef.current?.dispose(el);
    };
    // mount once per session (the workspace keys this component by session id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // follow the journal's light/dark switch
  useEffect(() => {
    const observer = new MutationObserver(() => {
      applyChartTheme(chartRef.current);
      applyChartTheme(chart2Ref.current);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  // second chart lifecycle (SMT compare or Multi-TF)
  useEffect(() => {
    if (!second || !kcRef.current || !box2Ref.current) return;
    const kc = kcRef.current;
    const chart = kc.init(box2Ref.current);
    chart2Ref.current = chart;
    if (chart) {
      applyChartTheme(chart);
      blindStyle(chart, blind);
      chart.setDataLoader({
        getBars: ({ callback }) => callback(tf2BarsRef.current, false),
        subscribeBar: () => {},
        unsubscribeBar: () => {},
      });
      if (ready) load2();
    }
    const el = box2Ref.current;
    return () => {
      if (chart)
        view2Ref.current = {
          space: chart.getBarSpace().bar,
          offset: chart.getOffsetRightDistance(),
        };
      if (el) kc.dispose(el);
      chart2Ref.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [second]);

  // another Multi-TF timeframe picked while the second chart stays open
  useEffect(() => {
    if (mtf && ready && chart2Ref.current) load2();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mtf]);

  // capital, leverage or risk % changed: a resting order sized from risk follows it
  useEffect(() => {
    setSizeErr("");
    const o = orderRef.current;
    if (!o?.autoSize) return;
    const q = Math.max(spec.step, autoQty(o.price, o.sl));
    // a smaller size that can't carry the targets keeps the old one
    if (ladderError({ contracts: q }, o.targets)) return bump();
    o.contracts = q;
    syncBox();
    bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.startBalance, session.leverage, session.riskPct, session.contract]);

  // session lines toggle → add/remove the SESSIONS indicator
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !kcRef.current || !ready) return;
    chart.removeIndicator({ name: "SESSIONS" });
    if (sessionsOn) {
      registerSessions(kcRef.current);
      chart.createIndicator({ name: "SESSIONS", paneId: "candle_pane" }, true);
    }
    try {
      localStorage.setItem("trainer:sessions", sessionsOn ? "on" : "off");
    } catch {
      /* storage unavailable */
    }
  }, [sessionsOn, ready]);

  // HTF level toggles → add/remove the LEVELS indicator
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !kcRef.current) return;
    refreshLevels();
    chart.removeIndicator({ name: "LEVELS" });
    if (lvlGroups.day || lvlGroups.week || lvlGroups.month || lvlGroups.year) {
      registerLevels(kcRef.current);
      chart.createIndicator({ name: "LEVELS", paneId: "candle_pane" }, true);
    }
    chart.resetData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvlGroups]);

  // ── drawings (persisted per session, with undo / redo) ──────────────
  const drawKey = drawingsKey(session.id);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const userOverlays = () =>
    ((chartRef.current?.getOverlays() ?? []) as any[]).filter(
      (o) => o.name && !INTERNAL_OVERLAYS.has(o.name) && o.id !== drawingIdRef.current,
    );
  const snapshot = () =>
    JSON.stringify(
      userOverlays().map((o) => ({ name: o.name, points: o.points, extendData: o.extendData })),
    );
  function persist(json: string) {
    if (!storeDrawings(drawKey, json))
      setStatus(
        "Zeichnungen konnten nicht gespeichert werden (Browser-Speicher voll oder gesperrt).",
      );
  }
  const syncHist = () =>
    setHistSize({ undo: histRef.current.past.length, redo: histRef.current.future.length });
  /** Every committed change goes through here: stored, and undoable. */
  function saveDrawings() {
    if (restoringRef.current || !chartRef.current) return;
    const json = snapshot();
    const h = histRef.current;
    if (json === h.current) return;
    h.past.push(h.current);
    if (h.past.length > 100) h.past.shift();
    h.future = [];
    h.current = json;
    persist(json);
    syncHist();
  }
  /** Replace all drawings with a snapshot without recording it. */
  function applySnapshot(json: string) {
    wipeOverlays();
    restoringRef.current = true;
    for (const d of JSON.parse(json) as SavedDrawing[]) userOverlay(d);
    restoringRef.current = false;
    histRef.current.current = json;
    persist(json);
    syncHist();
  }
  function undo() {
    const h = histRef.current;
    const prev = h.past.pop();
    if (prev === undefined) return;
    h.future.push(h.current);
    applySnapshot(prev);
  }
  function redo() {
    const h = histRef.current;
    const next = h.future.pop();
    if (next === undefined) return;
    h.past.push(h.current);
    applySnapshot(next);
  }
  function restoreDrawings(upTo?: number) {
    try {
      let raw = localStorage.getItem(drawKey);
      histRef.current = { past: [], future: [], current: "[]" };
      if (raw && upTo !== undefined) raw = dropDrawingsAfter(raw, upTo).json;
      if (raw) applySnapshot(raw);
      else syncHist();
    } catch {
      /* ignore bad json */
    }
  }
  /** A saved drawing (points given) or a new one to draw with a tool of the toolbar. */
  /** With Shift held, the moving end of a line snaps to the nearest 45° direction. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function snapLine(e: any) {
    const chart = chartRef.current;
    const id = e?.overlay?.id;
    if (!shiftRef.current || !chart || !id) return;
    // the overlay as klinecharts holds it now, not the event's copy from before its last move
    const o = chart.getOverlays({ id })[0];
    if (!o || !SNAP_OVERLAYS.has(o.name) || o.points.length < 2) return;
    const filter = { paneId: "candle_pane" };
    const px = chart.convertToPixel([o.points[0]!, o.points[1]!], filter) as {
      x?: number;
      y?: number;
    }[];
    if (px.some((c) => c.x == null || c.y == null)) return;
    const snapped = snapAngle(px[0] as { x: number; y: number }, px[1] as { x: number; y: number });
    const back = chart.convertFromPixel([snapped], filter) as {
      timestamp?: number;
      value?: number;
    }[];
    if (back[0]?.value == null) return;
    chart.overrideOverlay({ id, points: [o.points[0]!, { ...o.points[1]!, ...back[0] }] });
  }
  /**
   * Draw-the-fib scenario: a long fib starts at the low, a short one at the high.
   * Deliberately limited to the scenario (design decision): a fib alone has no direction, so
   * outside the drill the ticket side (default LONG) would flag every correct short fib.
   */
  function checkFibDirection(id?: string) {
    if (latest.current.session.scenario !== "draw-fib" || !id) return setFibHint("");
    const pts = chartRef.current?.getOverlays({ id })[0]?.points;
    const a = pts?.[0]?.value;
    const b = pts?.[1]?.value;
    if (a == null || b == null) return;
    setFibHint(fibWrongWay(sideRef.current, a, b) ? FIB_WRONG_WAY_HINT : "");
  }
  function userOverlay(cfg: SavedDrawing, tool?: ToolDef) {
    const chart = chartRef.current;
    if (!chart) return;
    const st = styleRef.current;
    const extendData: DrawStyle =
      (cfg.extendData as DrawStyle | undefined) ??
      ({ ...DEFAULT_STYLE, color: st.color, width: st.width, ...tool?.preset } as DrawStyle);
    const sw = switchesRef.current;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const create = chart.createOverlay.bind(chart) as (config: any) => unknown;
    const id = create({
      name: cfg.name,
      ...(cfg.points ? { points: cfg.points } : {}),
      extendData,
      ...(cfg.name === "parallelStraightLine"
        ? { styles: builtInStyles(styleOf(extendData)) }
        : {}),
      mode: sw.magnet,
      lock: sw.locked,
      visible: !sw.hidden,
      ...(AREA_OVERLAYS.has(cfg.name) ? { zLevel: -1, fixedZLevel: true } : {}),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onDrawing: (e: any) => (snapLine(e), false),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onDrawEnd: (e: any) => {
        snapLine(e);
        timers.later(() => {
          // the end point is final only after this event; save what the snap made of it
          if (shiftRef.current) (snapLine(e), saveDrawings());
        }, 0);
        drawingIdRef.current = null;
        setActiveTool(null);
        if (cfg.name === "fib") checkFibDirection(e?.overlay?.id);
        // TradingView asks for the words right away; the note is saved once they are typed
        if (cfg.name === "textNote") return (startTyping(e?.overlay?.id, true), false);
        saveDrawings();
        if (switchesRef.current.stay && tool) userOverlay({ name: tool.overlay }, tool);
        return false;
      },
      onPressedMoveEnd: () => (saveDrawings(), false),
      // klinecharts calls this before the drawing leaves the chart, so save a tick later
      onRemoved: () => {
        if (!restoringRef.current) setTimeout(saveDrawings);
        return false;
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      // a double click types the words right on the drawing; the settings stay one click away
      onDoubleClick: (e: any) =>
        cfg.name === "textNote" || CAN_TEXT.has(cfg.name)
          ? (startTyping(e?.overlay?.id, false), false)
          : (openSettings(e?.overlay?.id), false),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onSelected: (e: any) => {
        selRef.current = e?.overlay?.id ?? null;
        setSelInfo(
          e?.overlay
            ? { id: e.overlay.id, name: e.overlay.name, text: e.overlay.extendData?.text ?? "" }
            : null,
        );
        return false;
      },
      onDeselected: () => {
        selRef.current = null;
        setSelInfo(null);
        return false;
      },
    });
    if (!cfg.points) {
      drawingIdRef.current = typeof id === "string" ? id : null;
      setActiveTool(tool?.id ?? null);
    }
  }
  /** Leave the drawing tool: an unfinished drawing is dropped (Esc / cursor). */
  function cancelDrawing() {
    const id = drawingIdRef.current;
    drawingIdRef.current = null;
    setActiveTool(null);
    if (id) {
      restoringRef.current = true;
      chartRef.current?.removeOverlay({ id });
      restoringRef.current = false;
    }
  }
  function pickTool(tool: ToolDef) {
    cancelDrawing();
    armRef.current = null;
    setArmed(null);
    userOverlay({ name: tool.overlay }, tool);
  }
  function applyDrawing(d: EditedDrawing) {
    chartRef.current?.overrideOverlay({
      id: d.id,
      extendData: d.style,
      points: d.points,
      ...(d.name === "parallelStraightLine" ? { styles: builtInStyles(d.style) } : {}),
    });
    if (selInfo?.id === d.id) setSelInfo({ ...selInfo, text: d.style.text ?? "" });
  }
  function openSettings(id: string | undefined, tab?: "style" | "text" | "coords") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o = id ? (chartRef.current?.getOverlays({ id })[0] as any) : null;
    if (!o) return;
    const drawing: EditedDrawing = {
      id: o.id,
      name: o.name,
      style: styleOf(o.extendData),
      points: (o.points ?? []).map((p: EditedDrawing["points"][number]) => ({ ...p })),
    };
    setEditing({ drawing, tab, original: drawing });
  }
  /** Put a text box over the note so the words are typed where they appear. */
  function startTyping(id: string | undefined, fresh: boolean) {
    const chart = chartRef.current;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o = id ? (chart?.getOverlays({ id })[0] as any) : null;
    const p = o?.points?.[0];
    if (!chart || !o || !p) return;
    // a note is typed where it stands; a line gets its words at the middle of the line
    const onLine = o.name !== "textNote" && o.points.length > 1;
    const q = onLine ? o.points[1] : p;
    const at = chart.convertToPixel(
      onLine
        ? [
            { timestamp: p.timestamp, value: p.value },
            { timestamp: q.timestamp, value: q.value },
          ]
        : { timestamp: p.timestamp, value: p.value },
      { paneId: "candle_pane", absolute: true },
    ) as { x?: number; y?: number } | { x?: number; y?: number }[];
    const pos = Array.isArray(at)
      ? {
          x: ((at[0]?.x ?? NaN) + (at[1]?.x ?? NaN)) / 2,
          y: ((at[0]?.y ?? NaN) + (at[1]?.y ?? NaN)) / 2,
        }
      : at;
    if (pos.x === undefined || pos.y === undefined || Number.isNaN(pos.x + pos.y)) return;
    const style = styleOf(o.extendData);
    if (o.name === "textNote") chart.overrideOverlay({ id: o.id, visible: false });
    setTyping({
      id: o.id,
      x: pos.x,
      y: pos.y,
      text: style.text ?? "",
      color: style.color,
      size: style.textSize,
      fresh,
    });
  }
  /** Enter / clicking away keeps the words, Esc drops them; an empty new note is removed. */
  function stopTyping(commit: boolean) {
    const t = typing;
    const chart = chartRef.current;
    if (!t || !chart) return;
    setTyping(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o = chart.getOverlays({ id: t.id })[0] as any;
    if (!o) return;
    const text = t.text.trim();
    if (t.fresh && (!commit || !text)) {
      chart.removeOverlay({ id: t.id });
      return;
    }
    chart.overrideOverlay({ id: t.id, visible: !switchesRef.current.hidden });
    if (!commit) return;
    applyDrawing({
      id: o.id,
      name: o.name,
      points: o.points,
      style: { ...styleOf(o.extendData), text },
    });
    saveDrawings();
  }
  function closeSettings(commit: boolean) {
    if (!editing) return;
    if (commit) saveDrawings();
    else applyDrawing(editing.original);
    setEditing(null);
  }
  function patchSelected(change: Partial<DrawStyle>) {
    if (!selInfo) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const o = chartRef.current?.getOverlays({ id: selInfo.id })[0] as any;
    if (!o) return;
    const style = { ...styleOf(o.extendData), ...change };
    applyDrawing({ id: o.id, name: o.name, style, points: o.points });
    saveDrawings();
  }
  function forEachDrawing(change: Record<string, unknown>) {
    for (const o of userOverlays()) chartRef.current?.overrideOverlay({ id: o.id, ...change });
  }
  function removeSelected() {
    const id = selRef.current;
    if (!id) return;
    chartRef.current?.removeOverlay({ id });
    selRef.current = null;
    setSelInfo(null);
  }
  /** Take every drawing off the chart without recording or storing that. */
  function wipeOverlays() {
    const chart = chartRef.current;
    if (!chart) return;
    const was = restoringRef.current;
    restoringRef.current = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const o of chart.getOverlays() as any[])
      if (o.name && !INTERNAL_OVERLAYS.has(o.name)) chart.removeOverlay({ id: o.id });
    restoringRef.current = was;
    drawingIdRef.current = null;
    setActiveTool(null);
    selRef.current = null;
    setSelInfo(null);
  }
  /** Trash button: all drawings go in one undoable step. */
  function deleteAllDrawings() {
    wipeOverlays();
    saveDrawings();
  }
  /** Day change: drawings are removed from storage for good (no undo). */
  function clearDrawings() {
    wipeOverlays();
    histRef.current = { past: [], future: [], current: "[]" };
    syncHist();
    try {
      localStorage.removeItem(drawKey);
    } catch {
      /* ignore */
    }
  }

  // ── trading ─────────────────────────────────────────────────────────
  // ATR of the last candles on screen seeds SL/TP so the bracket scales with the timeframe.
  function atr(n = 14) {
    const b = tfBarsRef.current.slice(-(n + 1));
    let sum = 0;
    for (let i = 1; i < b.length; i++)
      sum += Math.max(
        b[i]!.high - b[i]!.low,
        Math.abs(b[i]!.high - b[i - 1]!.close),
        Math.abs(b[i]!.low - b[i - 1]!.close),
      );
    return b.length > 1 ? sum / (b.length - 1) : 0;
  }
  function seed(dir: Direction, entry: number) {
    const recent = tfBarsRef.current.slice(-30);
    const span = recent.length
      ? Math.max(...recent.map((x) => x.high)) - Math.min(...recent.map((x) => x.low))
      : 0;
    let stop = atr() || entry * 0.004;
    if (span > 0) stop = Math.min(stop, span * 0.15);
    stop = Math.max(spec.tick * 4, rt(stop));
    const off = dir === "LONG" ? -1 : 1;
    return { sl: rt(entry + off * stop), tp: rt(entry - off * stop * 2) };
  }
  // 1R = risk % of the current balance; leverage caps the size (balance × leverage ≥ notional)
  const maxQty = (entry: number) =>
    contractsForLeverage(
      latest.current.balance,
      session.leverage,
      entry,
      spec.pointValue,
      spec.step,
    );
  const autoQty = (entry: number, sl: number) =>
    Math.min(
      contractsForRisk(
        latest.current.balance,
        session.riskPct,
        entry,
        sl,
        spec.pointValue,
        spec.step,
      ),
      maxQty(entry),
    );

  // bracket overlay for the pending order or open position
  const tfBucket = (ts: number) => {
    const ms = TF_MS[tfRef.current] || 60_000;
    return Math.floor(ts / ms) * ms;
  };
  const tp1Qty = (x: { contracts: number; targets: Target[] }) =>
    x.targets.length
      ? (splitTargets(
          x.contracts,
          x.targets.map((t) => t.pct),
          spec.step,
        )[0] ?? 0)
      : x.contracts;
  const tp1Name = (x: { targets: Target[] }) =>
    x.targets.length > 1 || (x.targets[0] && x.targets[0].pct !== 100)
      ? `${x.targets[0]?.filled ? "✓ " : ""}TP1 · ${x.targets[0]?.pct} %`
      : "Ziel";
  function boxModel() {
    const o = orderRef.current;
    const p = posRef.current;
    if (p) {
      const pts = p.dir === "LONG" ? lastPrice() - p.entry : p.entry - lastPrice();
      const r0 = Math.abs(p.entry - p.stop0);
      return {
        anchor: p.entryAt,
        sl: p.sl,
        tp: tp1Of(p) ?? seed(p.dir, p.entry).tp,
        extend: {
          entry: p.entry,
          dir: p.dir,
          contracts: p.contracts,
          candles: boxWidthRef.current,
          riskUsd: Math.abs(p.entry - p.sl) * spec.pointValue * p.contracts,
          // TP1 closes only its share of the size
          rewardUsd: tp1Of(p) ? Math.abs(tp1Of(p)! - p.entry) * spec.pointValue * tp1Qty(p) : 0,
          tpName: tp1Name(p),
          openUsd: pts * spec.pointValue * p.contracts,
          hideMoney: privacyRef.current,
          rr: r0 && tp1Of(p) ? Math.abs(tp1Of(p)! - p.entry) / r0 : 0,
        },
      };
    }
    if (o)
      return {
        anchor: o.placedAt,
        sl: o.sl,
        tp: tp1Of(o) ?? seed(o.dir, o.price).tp,
        extend: {
          entry: o.price,
          dir: o.dir,
          contracts: o.contracts,
          candles: boxWidthRef.current,
          pending: orderLabel(o.dir, o.type),
          hideMoney: privacyRef.current,
          riskUsd: Math.abs(o.price - o.sl) * spec.pointValue * o.contracts,
          rewardUsd: tp1Of(o) ? Math.abs(tp1Of(o)! - o.price) * spec.pointValue * tp1Qty(o) : 0,
          tpName: tp1Name(o),
          rr: tp1Of(o) ? Math.abs(tp1Of(o)! - o.price) / Math.abs(o.price - o.sl) : 0,
        },
      };
    return null;
  }
  function drawBox() {
    const chart = chartRef.current;
    const m = boxModel();
    if (!chart) return;
    if (boxIdRef.current) chart.removeOverlay({ id: boxIdRef.current });
    boxIdRef.current = null;
    if (!m) return;
    const ts = tfBucket(m.anchor);
    const id = chart.createOverlay({
      name: "positionBox",
      points: [
        { timestamp: ts, value: m.sl },
        { timestamp: ts, value: m.tp },
        { timestamp: ts, value: m.extend.entry },
      ],
      extendData: m.extend,
      onPressedMoving: (ev: unknown) => (onDragBox(ev), false),
      onPressedMoveEnd: (ev: unknown) => (onDragBox(ev), false),
      onSelected: () => ((boxSelRef.current = true), false),
      onDeselected: () => ((boxSelRef.current = false), false),
    });
    boxIdRef.current = (Array.isArray(id) ? id[0] : id) ?? null;
    drawTargets();
  }
  /** TP2 / TP3 as their own draggable lines next to the box (TP1 is the box's top/bottom). */
  function drawTargets() {
    const chart = chartRef.current;
    if (!chart) return;
    for (const id of targetIdsRef.current) chart.removeOverlay({ id });
    targetIdsRef.current = [];
    const x = posRef.current ?? orderRef.current;
    const m = boxModel();
    if (!x || !m) return;
    const entry = posRef.current ? posRef.current.entry : orderRef.current!.price;
    const qtys = splitTargets(
      x.contracts,
      x.targets.map((t) => t.pct),
      spec.step,
    );
    const risk = Math.abs(entry - (posRef.current ? posRef.current.stop0 : x.sl));
    const rOf = (price: number) => `${risk ? (Math.abs(price - entry) / risk).toFixed(1) : "–"}R`;
    x.targets.forEach((t, i) => {
      if (i === 0) return;
      const money = Math.abs(t.price - entry) * spec.pointValue * (qtys[i] ?? 0);
      const id = chart.createOverlay({
        name: "targetLine",
        points: [{ timestamp: tfBucket(m.anchor), value: t.filled?.price ?? t.price }],
        extendData: {
          candles: boxWidthRef.current,
          pending: !posRef.current,
          filled: !!t.filled,
          // later targets fade like in the panel's ladder
          alpha: i === 1 ? 0.78 : 0.62,
          label: `${t.filled ? "✓ " : ""}TP${i + 1} · ${t.pct} % · ${rOf(t.price)} · ${privacyRef.current ? "••••" : `+$${money.toFixed(2)}`}`,
        },
        lock: !!t.filled,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onPressedMoveEnd: (ev: any) => {
          const v = ev?.overlay?.points?.[0]?.value;
          if (typeof v === "number") setTarget(i, rt(v));
          else drawTargets();
          return false;
        },
      });
      const one = Array.isArray(id) ? id[0] : id;
      if (one) targetIdsRef.current.push(one);
    });
  }
  // cheap refresh of labels (and anchor after a TF switch) without re-creating the overlay
  function syncBox() {
    const chart = chartRef.current;
    const m = boxModel();
    if (!chart || !m || !boxIdRef.current) return drawBox();
    const ts = tfBucket(m.anchor);
    chart.overrideOverlay({
      id: boxIdRef.current,
      points: [
        { timestamp: ts, value: m.sl },
        { timestamp: ts, value: m.tp },
        { timestamp: ts, value: m.extend.entry },
      ],
      extendData: m.extend,
    });
    drawTargets();
  }
  // the labels are painted on the canvas: repaint them when privacy changes
  useEffect(() => {
    if (boxIdRef.current) syncBox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privacy]);
  function clearBox() {
    if (chartRef.current && boxIdRef.current)
      chartRef.current.removeOverlay({ id: boxIdRef.current });
    boxIdRef.current = null;
    boxSelRef.current = false;
    for (const id of targetIdsRef.current) chartRef.current?.removeOverlay({ id });
    targetIdsRef.current = [];
  }

  // drag SL / TP handles; a moved level only counts from the current head on
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function onDragBox(e: any) {
    const pts = e?.overlay?.points;
    const s = pts?.[0]?.value;
    const t = pts?.[1]?.value;
    const en = pts?.[2]?.value;
    if (typeof s !== "number" || typeof t !== "number") return;
    const o = orderRef.current;
    const p = posRef.current;
    if (p) {
      // a filled entry is fixed — only SL/TP move (the entry handle snaps back in syncBox)
      if (rt(s) !== p.sl) setLevel("sl", rt(s), false);
      if (rt(t) !== tp1Of(p)) setTarget(0, rt(t), false);
    } else if (o) {
      o.sl = rt(s);
      if (o.targets[0]) o.targets[0].price = rt(t);
      else o.targets = [{ price: rt(t), pct: 100, since: o.placedAt }];
      if (typeof en === "number") {
        // moving a resting entry re-types it: below market a buy is a limit, above a stop
        const price = rt(en);
        const valid = o.dir === "LONG" ? price > o.sl : price < o.sl;
        if (valid && price !== o.price) {
          o.price = price;
          o.type = (o.dir === "LONG") === price < lastPrice() ? "limit" : "stop";
          setPriceIn(fmtPx(price));
          setOtype(o.type);
        }
      }
      if (o.autoSize) {
        const q = Math.max(spec.step, autoQty(o.price, o.sl));
        if (!ladderError({ contracts: q }, o.targets)) o.contracts = q;
      }
    }
    syncBox();
    bump();
  }
  /** Typed stop of a resting order (the keyboard alternative to dragging the stop line). */
  function setOrderStop(v: number) {
    const o = orderRef.current;
    if (!o || !Number.isFinite(v) || v === o.sl) return;
    if (o.dir === "LONG" ? v >= o.price : v <= o.price) {
      setStatus("Der Stop muss auf der Verlustseite des Einstiegs liegen.");
      bump(); // resets the field to the valid stop
      return;
    }
    o.sl = v;
    if (o.autoSize) {
      const q = Math.max(spec.step, autoQty(o.price, o.sl));
      if (!ladderError({ contracts: q }, o.targets)) o.contracts = q;
    }
    syncBox();
    bump();
  }
  function setLevel(role: "sl", v: number, redraw = true) {
    const p = posRef.current;
    if (!p || !Number.isFinite(v)) return;
    p.sl = v;
    p.slSince = cursorRef.current;
    if (cursorRef.current === p.entryAt) p.stop0 = v; // still sizing the initial stop
    if (redraw) syncBox();
    bump();
  }
  /** Move take-profit i of the order or position; a target that already filled stays put. */
  function setTarget(i: number, v: number, redraw = true) {
    const x = posRef.current ?? orderRef.current;
    const t = x?.targets[i];
    if (!x || !t || t.filled || !Number.isFinite(v)) return;
    t.price = v;
    if (posRef.current) t.since = cursorRef.current;
    if (redraw) syncBox();
    bump();
  }

  /** The ladder editor of a placed order or open position. */
  function ladderEditor(x: Pending | Pos) {
    const pos = "entryAt" in x ? x : null;
    const entry = pos ? pos.entry : (x as Pending).price;
    return (
      <TargetLadder
        rows={x.targets.map((t) => ({
          price: fmtPx(t.price),
          pct: String(t.pct),
          filled: t.filled?.price ?? null,
        }))}
        dir={x.dir}
        entry={entry}
        risk={Math.abs(entry - (pos ? pos.stop0 : x.sl))}
        qtys={splitTargets(
          x.contracts,
          x.targets.map((t) => t.pct),
          spec.step,
        )}
        contracts={x.contracts}
        step={spec.step}
        error={ladderErr}
        unit={spec.unit}
        pointValue={spec.pointValue}
        fmtPx={fmtPx}
        locked={!ladderOpen(x)}
        commit="blur"
        onPrice={(i, v) => setTarget(i, rt(num(v)))}
        onPct={setTargetPct}
        onRemove={removeTarget}
        onAdd={addLiveTarget}
        onPreset={livePreset}
      />
    );
  }

  // The ladder of a placed order or open position: targets and shares can change until the
  // first one fills, so a filled share never gets resized afterwards.
  const ladderOpen = (x: { targets: Target[] }) => !x.targets.some((t) => t.filled);
  function ladderError(x: { contracts: number }, targets: Target[]) {
    const pcts = targets.map((t) => t.pct);
    if (pcts.some((p) => !(p > 0)) || pcts.reduce((a, b) => a + b, 0) > 100)
      return "Anteile müssen über 0 % liegen und zusammen höchstens 100 % ergeben.";
    if (splitTargets(x.contracts, pcts, spec.step).some((q) => !(q > 0)))
      return `${x.contracts} ${spec.unit} reichen nicht für ${targets.length} Ziele mit diesen Anteilen.`;
    return "";
  }
  /** Replaces the ladder when it is valid, else says why in the status line. */
  function applyLadder(targets: Target[]) {
    const x = posRef.current ?? orderRef.current;
    if (!x || !ladderOpen(x)) return;
    const err = ladderError(x, targets);
    setLadderErr(err);
    if (err) {
      bump();
      return;
    }
    x.targets = targets;
    syncBox();
    bump();
  }
  /** One more target 1R beyond the last; the first split turns 100 % into 50/50. */
  function addLiveTarget() {
    const x = posRef.current ?? orderRef.current;
    if (!x || x.targets.length >= 3) return;
    const pos = posRef.current;
    const entry = pos ? pos.entry : orderRef.current!.price;
    const risk = Math.abs(entry - (pos ? pos.stop0 : x.sl));
    if (!(risk > 0)) return;
    const d = x.dir === "LONG" ? 1 : -1;
    const last = x.targets.at(-1)?.price ?? entry + d * risk;
    const since = pos ? cursorRef.current : orderRef.current!.placedAt;
    const used = x.targets.reduce((a, t) => a + t.pct, 0);
    const next = x.targets.map((t) => ({ ...t }));
    let pct = Math.max(0, 100 - used);
    const prev = next.at(-1);
    if (!prev) pct = 100;
    else if (!pct) {
      // nothing left to share: the new target takes half of the one before it
      pct = Math.floor(prev.pct / 2);
      prev.pct -= pct;
    }
    applyLadder([...next, { price: rt(last + d * risk), pct, since }]);
  }
  function setTargetPct(i: number, value: string) {
    const x = posRef.current ?? orderRef.current;
    if (!x?.targets[i]) return;
    applyLadder(x.targets.map((t, j) => (j === i ? { ...t, pct: num(value) } : t)));
  }
  /** A preset split: keeps the prices that exist, adds targets 1R apart for the rest. */
  function livePreset(pcts: number[]) {
    const x = posRef.current ?? orderRef.current;
    if (!x) return;
    const pos = posRef.current;
    const entry = pos ? pos.entry : orderRef.current!.price;
    const risk = Math.abs(entry - (pos ? pos.stop0 : x.sl));
    const d = x.dir === "LONG" ? 1 : -1;
    const since = pos ? cursorRef.current : orderRef.current!.placedAt;
    let last = x.targets[0]?.price ?? entry + d * risk;
    applyLadder(
      pcts.map((pct, i) => {
        const t = x.targets[i];
        if (t) {
          last = t.price;
          return { ...t, pct };
        }
        last = rt(last + d * risk);
        return { price: last, pct, since };
      }),
    );
  }
  function removeTarget(i: number) {
    const x = posRef.current ?? orderRef.current;
    if (!x) return;
    const next = x.targets.filter((_, j) => j !== i);
    // a single target left takes the whole size unless the trader split it on purpose
    if (next.length === 1 && x.targets.length === 2) next[0] = { ...next[0]!, pct: 100 };
    applyLadder(next);
  }

  // Market orders fill at the replay head's price; limit/stop orders rest until a revealed bar trades through.
  function submit(
    dir: Direction,
    type: OrderType,
    price: number,
    sl: number,
    targets: Target[],
    qty: number,
    autoSize = true,
  ) {
    if (busy() || !(qty > 0)) return;
    setLadderErr("");
    setSizeErr("");
    setTradeUndo(null); // a new order ends the chance to undo the previous close
    const trig = practiceRef.current.trigger.trim();
    const meta = {
      bias,
      notes: [why.trim(), trig && `Trigger: ${trig}`].filter(Boolean).join("\n"),
    };
    if (type === "market") {
      posRef.current = {
        dir,
        orderType: "market",
        entry: slip(price, dir === "LONG"),
        sl,
        targets: targets.map((t) => ({ ...t, since: cursorRef.current })),
        contracts: qty,
        entryAt: cursorRef.current,
        slSince: cursorRef.current,
        stop0: sl,
        ...meta,
      };
      excRef.current = { mfe: 0, mae: 0 };
      setStatus(`${dir === "LONG" ? "Long" : "Short"} ${qty}× @ ${fmtPx(price)}`);
    } else {
      orderRef.current = {
        dir,
        type,
        price,
        sl,
        targets,
        contracts: qty,
        placedAt: cursorRef.current,
        autoSize,
        ...meta,
      };
      setStatus(`${orderLabel(dir, type)} ${qty}× @ ${fmtPx(price)} platziert`);
    }
    setLast(null);
    drawBox();
    bump();
  }

  /** The ticket's take-profits in order, TP1 first. */
  function ticketTargets(): Target[] {
    const rows = [{ price: tpIn, pct: tp1Pct }, ...extraTps].filter((r) => r.price.trim());
    return rows.map((r) => ({
      price: rt(num(r.price)),
      pct: num(r.pct),
      since: cursorRef.current,
    }));
  }
  /** A new target one more 1R beyond the last one, sharing what's left of 100 %. */
  function addTarget() {
    const entry = otype === "market" ? lastPrice() : num(priceIn);
    const risk = Math.abs(entry - num(slIn));
    const last = num(extraTps.at(-1)?.price ?? tpIn);
    if (!(risk > 0) || !(last > 0) || extraTps.length >= 2) return;
    const dir = side === "LONG" ? 1 : -1;
    const used = num(tp1Pct) + extraTps.reduce((a, r) => a + num(r.pct), 0);
    let pct = Math.max(0, 100 - used);
    const rows = extraTps.map((r) => ({ ...r }));
    if (!pct) {
      // nothing left to share: the new target takes half of the one before it
      const prev = num(rows.at(-1)?.pct ?? tp1Pct);
      pct = Math.floor(prev / 2);
      if (rows.length) rows[rows.length - 1]!.pct = String(prev - pct);
      else setTp1Pct(String(prev - pct));
    }
    setExtraTps([...rows, { price: fmtPx(rt(last + dir * risk)), pct: String(pct) }]);
  }
  /** Writes ticket rows back into TP1 + the extra targets. */
  function setTicketRows(rows: { price: string; pct: string }[]) {
    setTpIn(rows[0]?.price ?? "");
    setTp1Pct(rows[0]?.pct ?? "100");
    setExtraTps(rows.slice(1));
  }
  function ticketPreset(pcts: number[]) {
    const entry = otype === "market" ? lastPrice() : num(priceIn);
    const risk = Math.abs(entry - num(slIn));
    if (!(entry > 0) || !(risk > 0)) return;
    const d = side === "LONG" ? 1 : -1;
    const rows = [{ price: tpIn, pct: tp1Pct }, ...extraTps];
    let last = num(tpIn) > 0 ? num(tpIn) : entry + d * risk;
    setTicketRows(
      pcts.map((pct, i) => {
        const r = rows[i];
        if (r && num(r.price) > 0) {
          last = num(r.price);
          return { price: r.price, pct: String(pct) };
        }
        last = rt(last + d * risk);
        return { price: fmtPx(last), pct: String(pct) };
      }),
    );
  }
  function removeTicketRow(i: number) {
    const rows = [{ price: tpIn, pct: tp1Pct }, ...extraTps];
    if (rows.length === 1) return setTicketRows([{ price: "", pct: "100" }]);
    const next = rows.filter((_, j) => j !== i);
    if (next.length === 1) next[0] = { ...next[0]!, pct: "100" };
    setTicketRows(next);
  }
  /** Lots of a resting order: typed = fixed, "" = back to sizing from risk %. */
  function setOrderSize(value: string) {
    const o = orderRef.current;
    if (!o) return;
    setLadderErr("");
    setSizeErr("");
    const max = maxQty(o.price);
    const auto = !value.trim();
    let q = auto ? Math.max(spec.step, autoQty(o.price, o.sl)) : floorStep(num(value), spec.step);
    if (!(q > 0)) return bump();
    if (!auto && q > max) {
      // never drop to 0: keep what the account can hold, or leave the size as it was
      setSizeErr(
        `Kapital × Hebel reicht nur für ${max} ${spec.unit} – Hebel erhöhen${spec.step === 1 ? " oder MNQ/MES wählen" : ""}.`,
      );
      if (max < spec.step) return bump();
      q = max;
    }
    const err = ladderError({ contracts: q }, o.targets);
    if (err) {
      setSizeErr(`${q} ${spec.unit} passen nicht zu den Zielen – erst Ziele entfernen.`);
      return bump();
    }
    o.contracts = q;
    o.autoSize = auto;
    syncBox();
    bump();
  }

  function placeFromTicket() {
    const market = lastPrice();
    const entry = otype === "market" ? market : rt(num(priceIn));
    const sl = rt(num(slIn));
    const qty = qtyIn.trim() ? floorStep(num(qtyIn), spec.step) : autoQty(entry, sl);
    submit(side, otype, entry, sl, ticketTargets(), qty, !qtyIn.trim());
  }
  // read per replay step by the ticket (it depends on the live price), not once per render
  const ticketErrorNow = () => {
    const market = lastPrice();
    const entry = otype === "market" ? market : num(priceIn);
    const sl = num(slIn);
    const targets = ticketTargets();
    if (!(entry > 0)) return "Preis eingeben.";
    if (!(sl > 0)) return "Stop-Loss eingeben.";
    if (side === "LONG" ? sl >= entry : sl <= entry)
      return side === "LONG"
        ? "Stop muss unter dem Entry liegen."
        : "Stop muss über dem Entry liegen.";
    for (const [i, t] of targets.entries())
      if (!(t.price > 0) || (side === "LONG" ? t.price <= entry : t.price >= entry))
        return `TP${i + 1} muss ${side === "LONG" ? "über" : "unter"} dem Entry liegen.`;
    const pctSum = targets.reduce((a, t) => a + t.pct, 0);
    if (targets.some((t) => !(t.pct > 0)) || pctSum > 100)
      return "Die Anteile der Ziele müssen über 0 % liegen und zusammen höchstens 100 % ergeben.";
    const max = maxQty(entry);
    if (max < spec.step)
      return `Kapital × Hebel reicht nicht für ${spec.step} ${session.contract} (Wert ${format(entry * spec.pointValue * spec.step).replace("+", "")}) – Hebel erhöhen${spec.step === 1 ? " oder Micro wählen" : ""}.`;
    const qty = qtyIn.trim() ? floorStep(num(qtyIn), spec.step) : autoQty(entry, sl);
    if (qty > max) return `Maximal ${max} ${session.contract} bei Hebel ${session.leverage}×.`;
    if (!(qty > 0))
      return `Stop zu weit für ${session.riskPct} % Risiko – ${spec.unit} manuell setzen.`;
    if (
      splitTargets(
        qty,
        targets.map((t) => t.pct),
        spec.step,
      ).some((q) => !(q > 0))
    )
      return `${qty} ${spec.unit} reichen nicht für ${targets.length} Ziele mit diesen Anteilen.`;
    return "";
  };

  // (re)seed SL/TP whenever side or order type changes, or the ticket is empty
  /** Seed SL/TP from ATR; `fresh` also moves a limit/stop price back to the market. */
  function reseed(dir = side, type = otype, fresh = false) {
    const market = lastPrice();
    if (!market) return;
    const keepPrice = !fresh && num(priceIn) > 0;
    const entry = type === "market" || !keepPrice ? market : num(priceIn);
    const s = seed(dir, entry);
    if (type !== "market" && !keepPrice) setPriceIn(fmtPx(rt(market)));
    setSlIn(fmtPx(s.sl));
    setTpIn(fmtPx(s.tp));
    // TP2 / TP3 keep their shares and move along, one more 1R each
    const r = Math.abs(entry - s.sl);
    const d = dir === "LONG" ? 1 : -1;
    setExtraTps((rows) =>
      rows.map((row, i) => ({ ...row, price: fmtPx(rt(s.tp + d * r * (i + 1))) })),
    );
  }

  const reseedRef = useRef(reseed);
  reseedRef.current = reseed;

  function evaluate() {
    const raw = rawRef.current;
    const shown = shownRef.current;
    const o = orderRef.current;
    if (o) {
      for (let i = firstAfter(raw, o.placedAt); i < shown; i++) {
        const px = fillPrice(o.dir, o.type, o.price, raw[i]!);
        if (px === null) continue;
        const at = raw[i]!.timestamp;
        posRef.current = {
          dir: o.dir,
          orderType: o.type,
          entry: o.type === "limit" ? px : slip(px, o.dir === "LONG"),
          sl: o.sl,
          targets: o.targets.map((t) => ({ ...t, since: at })),
          contracts: o.contracts,
          entryAt: at,
          slSince: at,
          stop0: o.sl,
          bias: o.bias,
          notes: o.notes,
        };
        orderRef.current = null;
        setStatus(`${orderLabel(o.dir, o.type)} ausgeführt @ ${fmtPx(px)}`);
        stopPlay(); // a fill stops the replay like a stop or target does (BT-08)
        drawBox();
        break;
      }
    }
    const p = posRef.current;
    if (!p) return;
    const qtys = splitTargets(
      p.contracts,
      p.targets.map((t) => t.pct),
      spec.step,
    );
    const w = walkLadder(
      {
        dir: p.dir,
        entry: p.entry,
        stop: p.sl,
        stopSince: p.slSince,
        entryAt: p.entryAt,
        contracts: p.contracts,
        targets: p.targets.map((t, i) => ({ ...t, qty: qtys[i] ?? 0 })),
      },
      raw.slice(firstAfter(raw, p.entryAt), shown),
    );
    excRef.current = { mfe: w.mfe, mae: w.mae };
    for (const f of w.fills) {
      p.targets[f.index]!.filled = { price: f.price, at: f.at };
      setStatus(`TP${f.index + 1} erreicht: ${qtys[f.index]} ${spec.unit} @ ${fmtPx(f.price)}`);
    }
    if (w.fills.length) syncBox();
    if (w.exit) closePosition(w.exit.price, w.exit.at, w.exit.reason);
  }

  function closePosition(
    price: number,
    at: number,
    reason: ExitReason,
    /** Called with the trade id once the trade and its screenshot are stored. */
    onSaved?: (tradeId: string) => void,
  ) {
    const p = posRef.current;
    if (!p || closingRef.current) return;
    closingRef.current = true;
    stopPlay();
    // stop and manual exits are taker fills; a take-profit is a resting limit
    if (reason !== "target") price = slip(price, p.dir === "SHORT");
    // the review panel comes first; the picture (needs the bracket still on the chart) is taken
    // right after the first paint, because encoding it blocks the page for a few hundred ms
    posRef.current = null;
    const wantShot = latest.current.screenshots;
    const cursorAtClose = cursorRef.current;
    const shotReady = new Promise<string | null>((resolve) => {
      requestAnimationFrame(() =>
        setTimeout(() => {
          let shot: string | null = null;
          // BT-89: the picture shows the main chart only and never a bar after the cursor
          // at the close; if the replay moved on in the meantime there is no picture
          const chart = chartRef.current;
          if (wantShot && chart && chartWithinCursor(chart.getDataList() as Bar[], cursorAtClose)) {
            try {
              shot = chart.getConvertPictureUrl(true, "jpeg", CHART.bg) ?? null;
            } catch {
              shot = null;
            }
          }
          clearBox();
          resolve(shot);
        }, 0),
      );
    });
    // take-profits that filled close their share; the rest closes here
    const qtys = splitTargets(
      p.contracts,
      p.targets.map((t) => t.pct),
      spec.step,
    );
    const partials = p.targets.flatMap((t, i) =>
      t.filled
        ? [{ price: t.filled.price, qty: qtys[i]!, at: t.filled.at, reason: `tp${i + 1}` }]
        : [],
    );
    const rest = Number((p.contracts - partials.reduce((a, c) => a + c.qty, 0)).toFixed(4));
    const exits = [
      ...partials,
      ...(rest > 1e-9 ? [{ price, qty: rest, at: Math.max(at, p.entryAt), reason }] : []),
    ];
    price = averageExit(exits);
    const input: ClosedTradeInput = {
      direction: p.dir,
      orderType: p.orderType,
      contracts: p.contracts,
      entry: p.entry,
      stop: p.stop0,
      target: tp1Of(p),
      exit: price,
      exits: exits.length > 1 ? exits : undefined,
      entryAt: p.entryAt,
      exitAt: Math.max(at, p.entryAt),
      exitReason: reason,
      mfePts: excRef.current.mfe,
      maePts: excRef.current.mae,
      timeframe: tfRef.current,
      bias: p.bias,
      notes: p.notes,
    };
    const pts = p.dir === "LONG" ? price - p.entry : p.entry - price;
    const risk = Math.abs(p.entry - p.stop0);
    setLast({
      input,
      pnl: pts * spec.pointValue * p.contracts - costPerUnit(spec) * p.contracts,
      r: risk ? pts / risk : 0,
      id: null,
      error: "",
    });
    setReview({ ...EMPTY_REVIEW, playbookId: practiceRef.current.setup });
    setTrigger("");
    setCritique(null);
    asideRef.current?.scrollTo({ top: 0 });
    setBias("");
    setWhy("");
    timers.later(() => reseedRef.current(undefined, undefined, true)); // fresh ticket
    setStatus(
      reason === "stop"
        ? "Stop-Loss erreicht"
        : reason === "target"
          ? "Ziel erreicht"
          : "Position geschlossen",
    );
    bump();
    latest.current
      .onClosed(input)
      .then(async (saved) => {
        setLast((l) => (l ? { ...l, id: saved.id, pnl: saved.pnl, r: saved.r } : l));
        const shot = await shotReady;
        if (shot) await uploadShot(saved.id, shot);
        onSaved?.(saved.id);
      })
      .catch((e) =>
        setLast((l) =>
          l ? { ...l, error: e instanceof Error ? e.message : "Speichern fehlgeschlagen." } : l,
        ),
      )
      .finally(() => {
        closingRef.current = false;
      });
  }
  async function uploadShot(id: string, dataUrl: string) {
    try {
      const blob = dataUrlToBlob(dataUrl);
      if (!blob) throw new Error("Invalid screenshot data");
      const form = new FormData();
      form.set("type", "backtest-trade");
      form.set("id", id);
      form.set("file", new File([blob], `backtest-${id}.jpg`, { type: "image/jpeg" }));
      const response = await fetch("/api/attachments", { method: "POST", body: form });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      onReviewed();
    } catch {
      // the trade is saved, only the optional picture is missing: say so (BT-16)
      setStatus(
        "Exit-Screenshot nicht gespeichert (Upload fehlgeschlagen); der Trade ist gesichert.",
      );
    }
  }
  function cancelOrder() {
    const o = orderRef.current;
    orderRef.current = null;
    clearBox();
    setStatus("Order storniert");
    if (o)
      offerUndo("Order storniert.", () => {
        if (busy()) return;
        orderRef.current = o;
        drawBox();
        setStatus("Order wiederhergestellt");
        bump();
      });
    bump();
  }
  const closeNow = () => {
    const p = posRef.current;
    if (!p) return;
    const at = cursorRef.current;
    // undo is offered only once the trade exists, and it is bound to exactly that trade id
    closePosition(lastPrice(), at, "manual", (tradeId) => {
      if (undoApplies(at, cursorRef.current, busy()))
        offerUndo("Position geschlossen.", () => void reopenPosition(p, tradeId), at);
    });
  };
  /** Takes a manual close back: only that saved trade is deleted and the position is open again. */
  async function reopenPosition(p: Pos, tradeId: string) {
    if (busy()) return;
    try {
      await postJson(`/api/backtest/trades/${tradeId}`, undefined, "DELETE");
    } catch {
      setStatus("Rückgängig fehlgeschlagen.");
      return;
    }
    closingRef.current = false;
    posRef.current = p;
    setLast((l) => (l?.id === tradeId ? null : l));
    drawBox();
    onReviewed();
    setStatus("Schließen rückgängig gemacht");
    bump();
  }
  function toBreakEven() {
    const p = posRef.current;
    if (!p) return;
    // net zero after commission and spread, not a small loss; like at a broker, a stop can't
    // sit on the wrong side of the market, so it waits until price has passed that level
    const be = breakEvenStop(p.dir, p.entry, spec);
    const px = lastPrice();
    if (p.dir === "LONG" ? px <= be : px >= be) {
      setStatus(
        `BE nach Kosten liegt bei ${fmtPx(be)} – erst möglich, wenn der Kurs ${p.dir === "LONG" ? "darüber steigt" : "darunter fällt"}.`,
      );
      return;
    }
    setLevel("sl", be);
  }
  function widenBox(d: 1 | -1) {
    boxWidthRef.current = Math.max(4, Math.min(60, boxWidthRef.current + d * 4));
    syncBox();
  }
  async function saveReview() {
    if (!last?.id) return;
    await postJson(
      `/api/backtest/trades/${last.id}`,
      { ...review, playbookId: review.playbookId || null },
      "PATCH",
    );
    onReviewed();
  }
  /** The last step of a trade: the review is saved and the panel is back at the bias. */
  async function finishReview() {
    try {
      await saveReview();
      setLast(null);
      setCritique(null);
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : "Speichern fehlgeschlagen.";
      setLast((l) => (l ? { ...l, error } : l));
    }
  }
  /** The review is saved first, so the mentor reads what the trader just wrote. */
  async function askCritique() {
    if (!last?.id) return;
    setCritiqueBusy(true);
    try {
      await saveReview();
      const r = await postJson<{ critique: string; sources: { id: string; title: string }[] }>(
        `/api/backtest/trades/${last.id}/critique`,
        {},
      );
      setCritique({ text: r.critique, sources: r.sources ?? [] });
    } catch (cause) {
      setCritique({
        text: cause instanceof Error ? cause.message : "Kritik fehlgeschlagen.",
        sources: [],
      });
    } finally {
      setCritiqueBusy(false);
    }
  }

  // chart click with Long/Short armed → order at the clicked price (limit or stop, like TradingView)
  function arm(dir: Direction) {
    if (busy()) return;
    const next = armRef.current === dir ? null : dir;
    armRef.current = next;
    setArmed(next);
    setStatus(next ? "In den Chart klicken, um den Entry zu setzen (Esc bricht ab)" : "");
  }
  function onChartClick(e: { clientX: number; clientY: number }) {
    const dir = armRef.current;
    const chart = chartRef.current;
    if (!dir || !chart || !boxRef.current) return;
    const rect = boxRef.current.getBoundingClientRect();
    const pt = chart.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }], {
      paneId: "candle_pane",
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clicked = (Array.isArray(pt) ? (pt[0] as any)?.value : (pt as any)?.value) as number;
    armRef.current = null;
    setArmed(null);
    if (!(clicked > 0)) return;
    const price = rt(clicked);
    const market = lastPrice();
    // the position tool always rests as an order, so its entry can still be dragged
    const type: OrderType = (dir === "LONG") === price <= market ? "limit" : "stop";
    const entry = price;
    const { sl, tp } = seed(dir, entry);
    const qty = Math.max(spec.step, autoQty(entry, sl));
    setSide(dir);
    setOtype(type);
    setPriceIn(fmtPx(entry));
    setSlIn(fmtPx(sl));
    setTpIn(fmtPx(tp));
    setExtraTps([]);
    setTp1Pct("100");
    submit(dir, type, entry, sl, [{ price: tp, pct: 100, since: cursorRef.current }], qty);
  }

  // keyboard: Space / Shift+↓ play, → / Shift+→ step, ← back, Esc disarm, Entf removes a drawing,
  // B / S ticket, Option+T / H / F drawing tools
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keysRef.current = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target as HTMLElement | null)) return;
    if (!ready) return;
    if (!singleKeys && isSingleCharacterKey(e)) return;
    const act = shortcutAction(e, { singleKeys });
    if (act) {
      e.preventDefault();
      if (act.type === "ticket") {
        // no new ticket while a position or order is open or a trade waits for its review
        if (!busy() && !last) {
          setSide(act.dir);
          reseed(act.dir);
        }
      } else if (act.type === "shot") {
        takeShot();
      } else {
        const tool = toolById(act.toolId);
        if (tool) pickTool(tool);
      }
      return;
    }
    if (isRepeatedToggle(e)) {
      e.preventDefault(); // a held key must not flip play/pause on every repeat
      return;
    }
    if (e.key === " " || (e.shiftKey && e.key === "ArrowDown")) {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stopPlay();
      step(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepBack();
    } else if (e.key === "Escape") {
      if (selectBarRef.current) {
        setSelectBar(false);
        setStatus("");
      }
      armRef.current = null;
      setArmed(null);
      cancelDrawing();
    } else if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z" || e.key === "y")) {
      e.preventDefault();
      if (e.key === "y" || e.shiftKey) redo();
      else undo();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (boxSelRef.current && orderRef.current) {
        e.preventDefault();
        cancelOrder();
      } else if (selRef.current) {
        e.preventDefault();
        removeSelected();
      }
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e);
    const onShift = (e: KeyboardEvent | MouseEvent | PointerEvent) => {
      shiftRef.current = e.shiftKey;
    };
    window.addEventListener("keydown", onKey);
    for (const t of ["keydown", "keyup", "pointermove", "pointerdown"] as const) {
      window.addEventListener(t, onShift as EventListener, true);
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      for (const t of ["keydown", "keyup", "pointermove", "pointerdown"] as const) {
        window.removeEventListener(t, onShift as EventListener, true);
      }
    };
  }, []);

  // tell the page when leaving would lose a trade (BT-65, UX-40): it warns on close and on links
  const unsaved = hasUnsavedTrade({
    order: !!orderRef.current,
    position: !!posRef.current,
    lastSaved: last ? last.id !== null : null,
  });
  useEffect(() => {
    onUnsavedChange?.(unsaved);
    return () => onUnsavedChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsaved]);

  // seed the ticket once data is there
  useEffect(() => {
    if (ready && !slIn) reseed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // ── render ──────────────────────────────────────────────────────────
  const o = orderRef.current;
  const p = posRef.current;
  /** Everything below that follows the live price is computed inside <Live>, per replay step. */
  const ticketLive = (market: number) => {
    const ticketEntry = otype === "market" ? market : num(priceIn);
    const ticketSl = num(slIn);
    const ticketQty = qtyIn.trim()
      ? floorStep(num(qtyIn), spec.step)
      : autoQty(ticketEntry, ticketSl);
    const ticketRisk =
      ticketEntry > 0 && ticketSl > 0
        ? Math.abs(ticketEntry - ticketSl) * spec.pointValue * ticketQty
        : 0;
    const afford = affordability(
      session.contract,
      balance,
      session.leverage,
      ticketEntry || market,
    );
    return { ticketEntry, ticketSl, ticketQty, ticketRisk, afford };
  };

  // Stable handler identities for the memoised toolbar; each one calls the newest closure.
  const tb = useStableHandlers({
    readHead: () => cursorRef.current,
    readAhead: () => {
      const total = rawRef.current.length;
      return total > 1 ? Math.floor((total - shownRef.current) / perStep()) : -1;
    },
    onTf: pickTf,
    toggleSmt: () => {
      setMtf(null);
      setSmt((v) => !v);
    },
    toggleMtf,
    toggleSessions: () => setSessionsOn((v) => !v),
    toggleLevel: (g: keyof LevelGroups) => setLvlGroups((v) => ({ ...v, [g]: !v[g] })),
    onToggleSelectBar: toggleSelectBar,
    onJump: () => jumpTo(new Date(`${jumpDate}T${jumpTime}:00`).getTime()),
    onRandom: () => void jumpRandom(),
    onToggleLog: () => setLogOpen((v) => !v),
    onStepBack: stepBack,
    onTogglePlay: togglePlay,
    onStep: step,
    onStepOne: saveStepOne,
    onSpeed: (s: number) => {
      setSpeed(s);
      if (isRunning()) startPlay(s);
    },
    onShot: takeShot,
    onScreenshots: saveScreenshots,
    onBlind: saveBlind,
    onSingleKeys: saveSingleKeys,
    onFibLevel: toggleFibLevel,
  });

  const layerCount = activeLayerCount(sessionsOn, lvlGroups, smt);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {confirmDialog}
      <PracticeBanner scenario={session.scenario} notes={session.notes} hint={fibHint} />
      {tradeUndo && undoApplies(tradeUndo.at, cursorRef.current, busy()) && (
        <UndoBanner
          key={tradeUndo.id}
          message={tradeUndo.message}
          onUndo={() => {
            tradeUndo.run();
            setTradeUndo(null);
          }}
          onExpire={() => setTradeUndo(null)}
        />
      )}
      <BacktestToolbar
        contract={session.contract}
        symbol={symbol}
        blind={blind}
        ready={ready}
        busy={busy()}
        tf={tf}
        onTf={tb.onTf}
        has30s={has30sRef.current}
        fine={fineRef.current !== null}
        smt={smt}
        toggleSmt={tb.toggleSmt}
        mtf={mtf}
        setMtf={setMtf}
        toggleMtf={tb.toggleMtf}
        sessionsOn={sessionsOn}
        toggleSessions={tb.toggleSessions}
        lvlGroups={lvlGroups}
        toggleLevel={tb.toggleLevel}
        layerCount={layerCount}
        selectBar={selectBar}
        onToggleSelectBar={tb.onToggleSelectBar}
        jumpDate={jumpDate}
        onJumpDate={setJumpDate}
        jumpTime={jumpTime}
        onJumpTime={setJumpTime}
        onJump={tb.onJump}
        onRandom={tb.onRandom}
        live={live}
        readHead={tb.readHead}
        readAhead={tb.readAhead}
        status={status}
        logOpen={logOpen}
        onToggleLog={tb.onToggleLog}
        statusLog={statusLog}
        playing={playing}
        onStepBack={tb.onStepBack}
        onTogglePlay={tb.onTogglePlay}
        onStep={tb.onStep}
        stepOne={stepOne}
        onStepOne={tb.onStepOne}
        speed={speed}
        onSpeed={tb.onSpeed}
        onShot={tb.onShot}
        screenshots={screenshots}
        onScreenshots={tb.onScreenshots}
        singleKeys={singleKeys}
        panelOpen={panelOpen}
        onTogglePanel={() => savePanelOpen(!panelOpen)}
        onSingleKeys={tb.onSingleKeys}
        onBlind={tb.onBlind}
        fibLevels={fibLevels}
        onFibLevel={tb.onFibLevel}
      />

      <div className="flex min-h-0 flex-1 gap-2">
        {/* drawing tools — grouped like TradingView's left toolbar */}
        <ToolStrip
          active={activeTool}
          onPick={pickTool}
          onCursor={cancelDrawing}
          magnet={magnet}
          onMagnet={(m) => {
            setMagnet(m);
            saveToolPrefs({ magnet: m });
            forEachDrawing({ mode: m });
          }}
          stay={stay}
          onStay={() => {
            setStay(!stay);
            saveToolPrefs({ stay: !stay });
          }}
          locked={locked}
          onLock={() => {
            setLocked(!locked);
            forEachDrawing({ lock: !locked });
          }}
          hidden={hidden}
          onHide={() => {
            setHidden(!hidden);
            forEachDrawing({ visible: hidden });
          }}
          canUndo={histSize.undo > 0}
          onUndo={undo}
          canRedo={histSize.redo > 0}
          onRedo={redo}
          onClear={deleteAllDrawings}
        >
          {/* TradingView Long/Short Position: pick, click the entry in the chart, drag SL/TP */}
          {(["LONG", "SHORT"] as const).map((d) => (
            <IconTool
              key={d}
              label={
                busy()
                  ? "Erst die offene Position/Order schließen"
                  : `${d === "LONG" ? "Long" : "Short"}-Position – in den Chart klicken`
              }
              active={armed === d}
              disabled={!ready || busy()}
              onClick={() => arm(d)}
            >
              <PositionIcon dir={d} />
            </IconTool>
          ))}
          <IconTool
            label="Linienstil (Farbe, Stärke) für neue Zeichnungen"
            onClick={() => setShowStyle((v) => !v)}
            active={showStyle}
            expanded={showStyle}
          >
            <span
              className="block h-4 w-4 rounded-full border border-border"
              style={{ background: lineColor }}
            />
          </IconTool>
          {showStyle && (
            <div className="absolute left-11 top-40 z-[var(--z-sticky)] w-44 space-y-2 rounded-lg border bg-popover p-2">
              <div className="text-meta">Linienstil</div>
              <div className="text-meta text-muted-foreground">Linienfarbe</div>
              <Swatches value={lineColor} onPick={(c) => saveLineStyle(c, lineWidth)} />
              <div className="text-meta text-muted-foreground">Stärke</div>
              <Segmented>
                {[1, 2, 3].map((w) => (
                  <ToolbarButton
                    key={w}
                    active={lineWidth === w}
                    onClick={() => saveLineStyle(lineColor, w)}
                  >
                    {w}px
                  </ToolbarButton>
                ))}
              </Segmented>
            </div>
          )}
        </ToolStrip>

        {editing && (
          <DrawingSettings
            drawing={editing.drawing}
            tab={editing.tab}
            onPreview={applyDrawing}
            onClose={closeSettings}
          />
        )}

        {/* chart(s), the replay scrubber sits under them */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-h-0 min-w-0 flex-1 gap-2">
            <div className="relative flex min-w-0 flex-1 flex-col">
              <div
                ref={boxRef}
                role="img"
                aria-label={chartLabel({ blind, market: labelOf(symbol), timeframe: tf })}
                aria-describedby={chartDescId}
                onClickCapture={onChartClick}
                // pressing and dragging belongs to the chart (lines, drawings), never to the
                // browser's own drag-and-drop of a selection or an image
                onDragStart={(e) => e.preventDefault()}
                className={cn(
                  "min-h-0 flex-1 select-none overflow-hidden rounded-lg border bg-[#121724]",
                  armed && "cursor-crosshair ring-1 ring-brand",
                )}
              />
              <Live store={live} read={() => (lastPrice() ? fmtPx(lastPrice()) : "")}>
                {(price) => (
                  <span id={chartDescId} className="sr-only">
                    {chartDescription(price || null)}
                  </span>
                )}
              </Live>
              {typing && (
                <input
                  autoFocus
                  value={typing.text}
                  onChange={(e) => setTyping({ ...typing, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") stopTyping(true);
                    else if (e.key === "Escape") stopTyping(false);
                  }}
                  onBlur={() => stopTyping(true)}
                  placeholder="Text"
                  size={Math.max(4, typing.text.length + 1)}
                  className="absolute z-[var(--z-sticky)] rounded-sm border border-brand bg-[#121724] px-1 font-semibold outline-none"
                  style={{
                    left: typing.x - 5,
                    top: typing.y,
                    transform: "translateY(-50%)",
                    color: typing.color,
                    fontSize: typing.size,
                  }}
                />
              )}
              {selInfo && (
                <div className="absolute bottom-9 left-2 z-[var(--z-sticky)] flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 rounded-lg border bg-[var(--surface-3)] p-1.5">
                  {!SELF_COLORED.has(selInfo.name) && (
                    <Swatches onPick={(color) => patchSelected({ color })} />
                  )}
                  {CAN_TEXT.has(selInfo.name) && (
                    <Input
                      value={selInfo.text}
                      onChange={(e) => {
                        // live while typing, one undo step when leaving the field
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        const o = chartRef.current?.getOverlays({ id: selInfo.id })[0] as any;
                        if (o)
                          applyDrawing({
                            id: o.id,
                            name: o.name,
                            points: o.points,
                            style: { ...styleOf(o.extendData), text: e.target.value },
                          });
                      }}
                      onBlur={saveDrawings}
                      placeholder="Beschriftung"
                      className="h-7 w-36 text-meta"
                    />
                  )}
                  <IconTool
                    label="Einstellungen (Doppelklick)"
                    onClick={() => openSettings(selInfo.id)}
                  >
                    <Settings2 className="size-3.5" />
                  </IconTool>
                  <IconTool label="Zeichnung löschen (Entf)" onClick={removeSelected}>
                    <Trash2 className="size-3.5" />
                  </IconTool>
                </div>
              )}
              {smt && (
                <span className="pointer-events-none absolute right-3 top-2 text-meta text-muted-foreground">
                  {blind ? "Chart 1" : labelOf(symbol)}
                </span>
              )}
            </div>
            {second && (
              <div className="relative flex min-w-0 flex-1 flex-col">
                <div
                  ref={box2Ref}
                  role="img"
                  aria-label={chartLabel({
                    blind,
                    market: labelOf(otherIndex(symbol)),
                    timeframe: mtf ?? tf,
                    extra: mtf ? "Multi-Timeframe" : "Vergleich",
                  })}
                  className="min-h-0 flex-1 overflow-hidden rounded-lg border bg-[#121724]"
                />
                <span className="pointer-events-none absolute right-3 top-2 text-meta text-muted-foreground">
                  {mtf
                    ? `Multi-TF · ${mtf}`
                    : `${blind ? "Chart 2" : labelOf(otherIndex(symbol))} · Vergleich`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* trading panel */}
        <aside
          ref={asideRef}
          className={cn(
            "flex w-[360px] shrink-0 flex-col overflow-y-auto rounded-lg border bg-card",
            !panelOpen && "hidden",
          )}
        >
          <AccountSettings session={session} locked={busy()} onSettings={onSettings} />
          {ready && (
            <Live
              store={live}
              read={() => {
                const t = ticketLive(lastPrice());
                return t.afford.ok ? 0 : t.ticketEntry || lastPrice(); // 0 = nothing to show
              }}
            >
              {() => {
                const { afford } = ticketLive(lastPrice());
                if (afford.ok) return null;
                return (
                  <div className="px-3 pt-3">
                    <CapitalNotice
                      contract={session.contract}
                      balance={balance}
                      leverage={session.leverage}
                      info={afford}
                      disabled={busy()}
                      onPickContract={(code) => onSettings({ contract: code })}
                    />
                  </div>
                );
              }}
            </Live>
          )}
          {!p && !o && !last && (
            <Live store={live} read={lastPrice}>
              {(market) => (
                <OrderSideToggle
                  side={side}
                  busy={busy()}
                  market={market}
                  onSide={(d) => {
                    setSide(d);
                    reseed(d);
                  }}
                />
              )}
            </Live>
          )}

          {!ready && <p className="px-3 text-meta text-muted-foreground">Kursdaten laden…</p>}

          {/* the trade that just closed: its review is all the panel shows until it is saved */}
          {last && !p && !o && (
            <LastTradeReview
              last={last}
              spec={spec}
              review={review}
              setReview={setReview}
              playbooks={playbookData?.playbooks ?? []}
              critique={critique}
              critiqueBusy={critiqueBusy}
              onSave={() => void finishReview()}
              onCritique={() => void askCritique()}
              onSkip={() => {
                setLast(null);
                setCritique(null);
              }}
            />
          )}

          {ready && !p && !o && !last && (
            <Live store={live} read={lastPrice}>
              {(market) => {
                const { ticketEntry, ticketSl, ticketQty, ticketRisk, afford } = ticketLive(market);
                return (
                  <OrderTicketPanel
                    contract={session.contract}
                    spec={spec}
                    side={side}
                    playbooks={playbookData?.playbooks ?? []}
                    setupTag={setupTag}
                    setSetupTag={setSetupTag}
                    trigger={trigger}
                    setTrigger={setTrigger}
                    biasOpen={biasOpen}
                    setBiasOpen={setBiasOpen}
                    bias={bias}
                    setBias={setBias}
                    why={why}
                    setWhy={setWhy}
                    otype={otype}
                    onOtype={(t) => {
                      setOtype(t);
                      if (t !== "market" && !(num(priceIn) > 0)) setPriceIn(fmtPx(rt(lastPrice())));
                    }}
                    priceIn={priceIn}
                    setPriceIn={setPriceIn}
                    slIn={slIn}
                    setSlIn={setSlIn}
                    tpIn={tpIn}
                    setTpIn={setTpIn}
                    tp1Pct={tp1Pct}
                    setTp1Pct={setTp1Pct}
                    extraTps={extraTps}
                    setExtraTps={setExtraTps}
                    ticketEntry={ticketEntry}
                    ticketSl={ticketSl}
                    ticketQty={ticketQty}
                    ticketRisk={ticketRisk}
                    ticketError={ticketErrorNow()}
                    maxQty={maxQty(ticketEntry)}
                    qtyIn={qtyIn}
                    setQtyIn={setQtyIn}
                    affordOk={afford.ok}
                    addTarget={addTarget}
                    ticketPreset={ticketPreset}
                    removeTicketRow={removeTicketRow}
                    onReseed={reseed}
                    onPlace={placeFromTicket}
                  />
                );
              }}
            </Live>
          )}

          {ready && o && (
            <PendingOrderPanel
              o={o}
              spec={spec}
              maxQty={maxQty(o.price)}
              sizeErr={sizeErr}
              onSize={setOrderSize}
              onStop={(v) => setOrderStop(rt(num(v)))}
              ladder={ladderEditor(o)}
              onCancel={cancelOrder}
            />
          )}

          {ready && p && (
            <Live
              store={live}
              read={() => `${lastPrice()}|${excRef.current.mfe}|${excRef.current.mae}`}
            >
              {() => {
                const market = lastPrice();
                const openPts = p.dir === "LONG" ? market - p.entry : p.entry - market;
                return (
                  <OpenPositionPanel
                    p={p}
                    contract={session.contract}
                    openUsd={openPts * spec.pointValue * p.contracts}
                    openR={p.stop0 !== p.entry ? openPts / Math.abs(p.entry - p.stop0) : 0}
                    mfe={excRef.current.mfe}
                    mae={excRef.current.mae}
                    onStop={(v) => setLevel("sl", rt(num(v)))}
                    ladder={ladderEditor(p)}
                    onBreakEven={toBreakEven}
                    onWiden={widenBox}
                    onCloseNow={closeNow}
                  />
                );
              }}
            </Live>
          )}
        </aside>
      </div>
    </div>
  );
}

// ── small presentational helpers ──────────────────────────────────────
function Divider() {
  return <span className="mx-0.5 h-5 w-px bg-border" />;
}
function IconTool({
  label,
  active,
  expanded,
  disabled,
  children,
  onClick,
}: {
  label: string;
  active?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        active && "bg-accent text-foreground",
        "disabled:pointer-events-none disabled:opacity-40",
      )}
    >
      {children}
    </button>
  );
}
/** TradingView's position-tool glyph: target zone over stop zone (flipped for short). */
function PositionIcon({ dir }: { dir: Direction }) {
  const [top, bottom] =
    dir === "LONG" ? ["var(--profit-fill)", "var(--loss)"] : ["var(--loss)", "var(--profit-fill)"];
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
      <rect x="2" y="2" width="12" height="6" rx="1" fill={top} opacity="0.85" />
      <rect x="2" y="8" width="12" height="6" rx="1" fill={bottom} opacity="0.85" />
      <path d="M1 8h14" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
function Swatches({ value, onPick }: { value?: string; onPick: (c: string) => void }) {
  return (
    <div className="flex gap-1">
      {DRAW_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-label={`Farbe ${c}`}
          onClick={() => onPick(c)}
          className={cn(
            "size-6 rounded-full border border-border",
            value === c && "ring-2 ring-ring ring-offset-1 ring-offset-popover",
          )}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}
/** Contract, capital, leverage and risk — edited right in the session, saved on blur / Enter. */
function AccountSettingsImpl({
  session,
  locked,
  onSettings,
}: {
  session: BacktestSession;
  locked: boolean;
  onSettings: (change: SessionSettingsChange) => void;
}) {
  const realistic = session.fillModel === "realistic";
  const fillFields = [
    ["feeBps", "Taker bps", session.feeBps ?? 4.5],
    ["makerFeeBps", "Maker bps", session.makerFeeBps ?? 1.5],
    ["slippageTicks", "Slippage Ticks", session.slippageTicks ?? 0],
  ] as const;
  const fields = [
    ["startBalance", "Kapital $", session.startBalance],
    ["leverage", "Hebel ×", session.leverage],
    ["riskPct", "Risiko %", session.riskPct],
  ] as const;
  return (
    <div className="space-y-2 border-b p-3">
      <Segmented className="w-full">
        {(Object.keys(CONTRACTS) as (keyof typeof CONTRACTS)[]).map((code) => (
          <ToolbarButton
            key={code}
            className="flex-1"
            active={session.contract === code}
            disabled={locked}
            title={`${CONTRACTS[code].label} · $${CONTRACTS[code].pointValue}/Punkt · $${CONTRACTS[code].commission} Gebühr RT + ${CONTRACTS[code].spread} Spread`}
            onClick={() => session.contract !== code && onSettings({ contract: code })}
          >
            {code}
          </ToolbarButton>
        ))}
      </Segmented>
      <div className="grid grid-cols-3 gap-1.5">
        {fields.map(([key, label, value]) => (
          <Field key={key} label={label}>
            <MonetaryField sensitive={key === "startBalance"}>
              <Input
                key={`${key}${value}`}
                defaultValue={String(value)}
                inputMode="decimal"
                className="h-8 px-2 font-mono text-body"
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const v = num(e.target.value);
                  if (v > 0 && v !== value) onSettings({ [key]: v });
                  else e.target.value = String(value);
                }}
              />
            </MonetaryField>
          </Field>
        ))}
      </div>
      <Segmented className="w-full">
        {(["classic", "realistic"] as const).map((model) => (
          <ToolbarButton
            key={model}
            className="flex-1"
            active={(session.fillModel ?? "classic") === model}
            disabled={locked}
            title={
              model === "classic"
                ? "Round-Turn-Gebühr plus Spread je Kontrakt"
                : "Maker-/Taker-Gebühren in bps und Slippage in Ticks"
            }
            onClick={() =>
              !locked &&
              (session.fillModel ?? "classic") !== model &&
              onSettings({ fillModel: model })
            }
          >
            {model === "classic" ? "Kosten klassisch" : "Kosten realistisch"}
          </ToolbarButton>
        ))}
      </Segmented>
      {realistic && (
        <div className="grid grid-cols-3 gap-1.5">
          {fillFields.map(([key, label, value]) => (
            <Field key={key} label={label}>
              <Input
                key={`${key}${value}`}
                defaultValue={String(value)}
                inputMode="decimal"
                disabled={locked}
                className="h-8 px-2 font-mono text-body"
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const v = num(e.target.value);
                  if (v >= 0 && v !== value) onSettings({ [key]: v });
                  else e.target.value = String(value);
                }}
              />
            </Field>
          ))}
        </div>
      )}
    </div>
  );
}
const AccountSettings = memo(AccountSettingsImpl);

/** A share of the position in percent, beside a take-profit price. */
