import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  LastTradeReview,
  OpenPositionPanel,
  orderLabel,
  PendingOrderPanel,
} from "@/components/backtest/positions-and-history-panel";
import type { LastTrade, Pending, Pos } from "@/components/backtest/types";
import { CONTRACTS } from "@/lib/backtest";

const noop = () => {};
const spec = CONTRACTS.NQ;
const target = { price: 20100, pct: 100, since: 1 };

describe("orderLabel", () => {
  it("names side and type", () => {
    expect(orderLabel("LONG", "limit")).toBe("Buy Limit");
    expect(orderLabel("SHORT", "stop")).toBe("Sell Stop");
    expect(orderLabel("LONG", "market")).toBe("Buy Market");
  });
});

describe("PendingOrderPanel", () => {
  const o: Pending = {
    dir: "LONG",
    type: "limit",
    price: 19950,
    sl: 19900,
    targets: [target],
    contracts: 2,
    placedAt: 1,
    autoSize: true,
    bias: "",
    notes: "",
  };
  const html = (over = {}) =>
    renderToStaticMarkup(
      createElement(PendingOrderPanel, {
        o,
        spec,
        maxQty: 7,
        sizeErr: "",
        onSize: noop,
        onStop: noop,
        ladder: createElement("div", null, "LADDER"),
        onCancel: noop,
        ...over,
      }),
    );
  it("shows the order, its auto size hint, the ladder slot and the cancel button", () => {
    const h = html();
    expect(h).toContain("Buy Limit");
    expect(h).toContain("wartet auf Ausführung");
    expect(h).toContain("max 7 · auto aus Risiko %");
    expect(h).toContain("LADDER");
    expect(h).toContain("Order stornieren");
  });
  it("lets the stop be typed, not only dragged in the chart (A11Y-48)", () => {
    const h = html();
    expect(h).toContain("Stop-Loss");
    expect(h).toContain('value="19900.00"');
  });
  it("shows a size error and the auto reset only for a manual size", () => {
    const h = html({ o: { ...o, autoSize: false }, sizeErr: "zu groß" });
    expect(h).toContain("zu groß");
    expect(h).toContain(">auto<");
    expect(html()).not.toContain(">auto<");
  });
});

describe("OpenPositionPanel", () => {
  const p: Pos = {
    dir: "SHORT",
    orderType: "market",
    entry: 20000,
    sl: 20050,
    targets: [target],
    contracts: 1,
    entryAt: 1,
    slSince: 1,
    stop0: 20050,
    bias: "",
    notes: "",
  };
  it("shows direction, entry, live result, excursions and the close buttons", () => {
    const h = renderToStaticMarkup(
      createElement(OpenPositionPanel, {
        p,
        contract: "NQ",
        openUsd: 100,
        openR: 0.5,
        mfe: 25,
        mae: 10,
        onStop: noop,
        ladder: createElement("div", null, "LADDER"),
        onBreakEven: noop,
        onWiden: noop,
        onCloseNow: noop,
      }),
    );
    expect(h).toContain("Short");
    expect(h).toContain("1× NQ");
    expect(h).toContain("@ 20000.00");
    expect(h).toContain("+0.50R");
    expect(h).toContain("0.50R / 0.20R");
    expect(h).toContain("Jetzt zum Marktpreis schließen");
  });
});

describe("LastTradeReview", () => {
  const last = {
    input: { direction: "LONG", entry: 20000, exitReason: "target", exits: [] },
    pnl: 120,
    r: 1.5,
    id: "t1",
    error: "",
  } as unknown as LastTrade;
  const review = {
    playbookId: "",
    mistakes: "",
    learnings: "",
    thoughts: "",
    emotion: "Calm",
    followedPlan: true,
  };
  const html = (over = {}) =>
    renderToStaticMarkup(
      createElement(LastTradeReview, {
        last,
        spec,
        review,
        setReview: noop,
        playbooks: [{ id: "pb", name: "ORB" }],
        critique: null,
        critiqueBusy: false,
        onSave: noop,
        onCritique: noop,
        onSkip: noop,
        ...over,
      }),
    );
  it("shows result, review form and German emotion labels once saved", () => {
    const h = html();
    expect(h).toContain("Trade beendet");
    expect(h).toContain("gespeichert");
    expect(h).toContain("+1.50R");
    expect(h).toContain("ORB");
    expect(h).toContain("Ruhig");
    expect(h).toContain("Review speichern");
  });
  it("shows only the result while the trade is still being saved", () => {
    const h = html({ last: { ...last, id: null } });
    expect(h).toContain("speichert…");
    expect(h).not.toContain("Review speichern");
  });
});
