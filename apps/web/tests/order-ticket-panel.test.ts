import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderSideToggle, OrderTicketPanel } from "@/components/backtest/order-ticket-panel";
import { CONTRACTS } from "@/lib/backtest";

const noop = () => {};
const ticket = {
  contract: "NQ",
  spec: CONTRACTS.NQ,
  side: "LONG" as const,
  playbooks: [],
  setupTag: "",
  setSetupTag: noop,
  trigger: "",
  setTrigger: noop,
  biasOpen: false,
  setBiasOpen: noop,
  bias: "bullish",
  setBias: noop,
  why: "",
  setWhy: noop,
  otype: "market" as const,
  onOtype: noop,
  priceIn: "",
  setPriceIn: noop,
  slIn: "19900.00",
  setSlIn: noop,
  tpIn: "20100.00",
  setTpIn: noop,
  tp1Pct: "100",
  setTp1Pct: noop,
  extraTps: [],
  setExtraTps: noop,
  ticketEntry: 20000,
  ticketSl: 19900,
  ticketQty: 2,
  ticketRisk: 4000,
  ticketError: "",
  maxQty: 5,
  qtyIn: "",
  setQtyIn: noop,
  affordOk: true,
  addTarget: noop,
  ticketPreset: noop,
  removeTicketRow: noop,
  onReseed: noop,
  onPlace: noop,
};
const html = (over: Partial<Parameters<typeof OrderTicketPanel>[0]> = {}) =>
  renderToStaticMarkup(createElement(OrderTicketPanel, { ...ticket, ...over }));

describe("OrderSideToggle", () => {
  it("marks the active side and shows the market price", () => {
    const h = renderToStaticMarkup(
      createElement(OrderSideToggle, { side: "SHORT", busy: false, market: 20012.5, onSide: noop }),
    );
    expect(h).toContain("Kaufen");
    expect(h).toContain("Verkaufen");
    expect(h).toContain("20012.50");
    expect(h).toContain('aria-pressed="true"');
  });
});

describe("OrderTicketPanel", () => {
  it("shows the order button with size and contract, and the auto size hint", () => {
    const h = html();
    expect(h).toContain("Kaufen 2");
    expect(h).toContain("NQ");
    expect(h).toContain("max 5 · auto");
    expect(h).toContain("Bias: Bullish");
  });

  it("disables the button and shows the error when the ticket is invalid", () => {
    const h = html({ ticketError: "Stop falsch" });
    expect(h).toContain("Stop falsch");
    expect(h).toMatch(/<button[^>]*disabled[^>]*>[^]*Kaufen/);
  });

  it("limit orders get a price field, market orders do not", () => {
    expect(html({ otype: "limit", priceIn: "19950.00" })).toContain("Preis");
    expect(html()).not.toContain(">Preis<");
  });

  it("says 'Zu wenig Kapital' when the size is not affordable", () => {
    expect(html({ affordOk: false })).toContain("Zu wenig Kapital");
  });
});
