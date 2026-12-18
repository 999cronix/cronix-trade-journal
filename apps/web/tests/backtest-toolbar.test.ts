import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BacktestToolbar } from "@/components/backtest/backtest-toolbar";
import { NO_LEVELS } from "@/lib/trainer-levels";

const noop = () => {};
const base = {
  contract: "NQ",
  symbol: "US100",
  blind: false,
  ready: true,
  busy: false,
  tf: "5m",
  onTf: noop,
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
  head: null,
  status: "",
  statusLine: "12 Kerzen voraus",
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
});
