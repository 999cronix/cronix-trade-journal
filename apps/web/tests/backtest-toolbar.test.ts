import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BacktestToolbar } from "@/components/backtest/backtest-toolbar";
import { NO_LEVELS } from "@/lib/trainer-levels";
import { createLiveStore } from "@/hooks/use-live-store";

const noop = () => {};
const base = {
  contract: "NQ",
  symbol: "US100",
  blind: false,
  ready: true,
  busy: false,
  tf: "5m",
  onTf: noop,
  has30s: false,
  fine: false,
  smt: false,
  toggleSmt: noop,
  mtf: null,
  setMtf: noop,
  toggleMtf: noop,
  sessionsOn: true,
  toggleSessions: noop,
  lvlGroups: NO_LEVELS,
  toggleLevel: noop,
  layerCount: 0,
  selectBar: false,
  onToggleSelectBar: noop,
  jumpDate: "",
  onJumpDate: noop,
  jumpTime: "15:00",
  onJumpTime: noop,
  onJump: noop,
  onRandom: noop,
  live: createLiveStore(),
  readHead: () => 0,
  readAhead: () => 12,
  status: "",
  logOpen: false,
  onToggleLog: noop,
  statusLog: [],
  playing: false,
  onStepBack: noop,
  onTogglePlay: noop,
  onStep: noop,
  stepOne: false,
  onStepOne: noop,
  speed: 2,
  onSpeed: noop,
  onShot: noop,
  screenshots: true,
  onScreenshots: noop,
  singleKeys: true,
  panelOpen: true,
  onTogglePanel: noop,
  onSingleKeys: noop,
  onBlind: noop,
  fibLevels: [0.5],
  onFibLevel: noop,
};
const html = (over: Partial<typeof base> = {}) =>
  renderToStaticMarkup(createElement(BacktestToolbar, { ...base, ...over }));

describe("BacktestToolbar", () => {
  it("shows contract, timeframes, speeds and the status line", () => {
    const h = html();
    expect(h).toContain("NQ");
    expect(h).toContain("Nasdaq 100");
    expect(h).toContain(">15m<");
    expect(h).toContain(">10×<");
    expect(h).toContain("12 Kerzen voraus");
    expect(h).toContain('aria-label="Play"');
  });

  it("shows the message instead of the candle counter, the lock hint while a trade is open", () => {
    expect(html({ status: "Order storniert" })).toContain("Order storniert");
    expect(html({ status: "Order storniert" })).not.toContain("Kerzen voraus");
    expect(html({ busy: true })).toContain(
      "← gesperrt, solange eine position oder order offen ist",
    );
    expect(html({ readAhead: () => -1 })).not.toContain("Kerzen voraus");
    expect(html({ ready: false })).not.toContain("Kerzen voraus");
  });

  it("shows the replay head, with the date hidden in blind mode", () => {
    const at = Date.UTC(2024, 2, 5, 14, 30);
    const full = html({ readHead: () => at });
    const blind = html({ readHead: () => at, blind: true });
    expect(full).toContain("2024");
    expect(blind).not.toContain("2024");
    expect(blind).toMatch(/\d\d:\d\d/);
  });

  it("hides the contract in blind mode and labels pause while playing", () => {
    const h = html({ blind: true, playing: true });
    expect(h).toContain("Blind");
    expect(h).not.toContain("Nasdaq 100");
    expect(h).toContain('aria-label="Pause"');
  });

  it("offers SMT only for the two indices and locks step-back while a trade is open", () => {
    expect(html()).toContain("SMT");
    expect(html({ symbol: "XAUUSD", contract: "GC" })).not.toContain("SMT-Divergenz");
    expect(html({ busy: true })).toContain("Zurück: Gesperrt");
  });

  it("has a button that hides and shows the trading panel (BT-49)", () => {
    const open = html({ panelOpen: true });
    expect(open).toContain('aria-label="Handels-Panel ausblenden"');
    expect(open).toContain('aria-pressed="false"');
    const closed = html({ panelOpen: false });
    expect(closed).toContain('aria-label="Handels-Panel einblenden"');
    expect(closed).toContain('aria-pressed="true"');
  });
});

describe("30s button", () => {
  const html = (props: Partial<typeof base>) =>
    renderToStaticMarkup(createElement(BacktestToolbar, { ...base, ...props }));

  it("is greyed out with the download command while there is no s30 file", () => {
    expect(html({})).toMatch(
      /title="Keine 30s-Daten: pnpm data:update --tf s30"><button[^>]*disabled/,
    );
  });
  it("says so when the file does not cover the current day", () => {
    expect(html({ has30s: true })).toContain("30s-Daten decken diesen Zeitpunkt nicht ab");
  });
  it("is usable when 30s candles are loaded", () => {
    const out = html({ has30s: true, fine: true });
    expect(out).not.toContain("Keine 30s-Daten");
    expect(out).toContain('title="30s-Daten"');
    expect(out).toMatch(/>30s<\/button>/);
  });
});
