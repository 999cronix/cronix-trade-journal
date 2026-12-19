// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BacktestToolbar } from "@/components/backtest/backtest-toolbar";
import { ShortcutsMenu } from "@/components/backtest/toolbar-menus";
import { NO_LEVELS } from "@/lib/trainer-levels";
import { createLiveStore } from "@/hooks/use-live-store";

const noop = () => {};
const props = {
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

/** Buttons that show no text (icon only) must carry their name in aria-label (A11Y-02/BT). */
function unnamedIconButtons(markup: string) {
  const box = document.createElement("div");
  box.innerHTML = markup;
  return [...box.querySelectorAll("button")].filter(
    (b) => !(b.textContent ?? "").trim() && !b.getAttribute("aria-label"),
  );
}

describe("toolbar icon buttons", () => {
  it("every icon-only button has an aria-label", () => {
    const bad = unnamedIconButtons(renderToStaticMarkup(createElement(BacktestToolbar, props)));
    expect(bad.map((b) => b.outerHTML.slice(0, 120))).toEqual([]);
  });
  it("the shortcut button has a name", () => {
    expect(unnamedIconButtons(renderToStaticMarkup(createElement(ShortcutsMenu)))).toEqual([]);
  });
});
