import { readdirSync, readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CalendarPnl } from "@/components/calendar-pnl";
import { CapitalNotice } from "@/components/backtest/capital-notice";
import {
  OpenPositionPanel,
  PendingOrderPanel,
} from "@/components/backtest/positions-and-history-panel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CONTRACTS } from "@/lib/backtest";
import { redactMoney } from "@/lib/money-mask";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

// Without a provider the privacy context is "on", exactly like the first paint in the app.
const html = (node: ReactElement) =>
  renderToStaticMarkup(createElement(TooltipProvider, null, node));
/** An amount anywhere in the markup, attributes included. */
const AMOUNT = /[$€]\s?\d|\d\s?(\$|€|USD\b)/;

describe("redactMoney", () => {
  it("masks amounts and keeps R and percent", () => {
    expect(redactMoney("Daily loss limit hit (-$620 of -$500). +1.5R, 40 %, 12 trades")).toBe(
      "Daily loss limit hit (•••• of ••••). +1.5R, 40 %, 12 trades",
    );
    expect(redactMoney("net 1,234.50 USD and €90, −$1.2k, 300 $")).toBe(
      "net •••• and ••••, ••••, ••••",
    );
  });
});

describe("privacy mode keeps amounts out of the DOM", () => {
  it("calendar cells, week and month totals", () => {
    const day = { date: "2026-03-02", netPnl: 1234.5, trades: 3 };
    const out = html(
      createElement(CalendarPnl, {
        calendar: {
          weeks: [
            { days: [day, null, null, null, null, null, null], weekNetPnl: 1234.5, weekTrades: 3 },
          ],
          tradingDays: 1,
          winningDays: 1,
          monthNetPnl: 1234.5,
        } as never,
      }),
    );
    expect(out).not.toMatch(AMOUNT);
    expect(out).not.toContain("1,234");
    expect(out).not.toContain("1.2K");
    // the colour must not tell profit from loss either
    expect(out).not.toMatch(/profit|loss/);
  });

  it("backtest capital notice and order panels", () => {
    const notice = html(
      createElement(CapitalNotice, {
        contract: "NQ",
        balance: 5000,
        leverage: 1,
        info: {
          ok: false,
          unitValue: 400000,
          neededCapital: 400000,
          neededLeverage: 80,
          micro: { code: "MNQ", unitValue: 40000, fits: true },
        } as never,
        disabled: false,
        onPickContract: () => {},
      }),
    );
    expect(notice).not.toMatch(AMOUNT);
    expect(notice).not.toContain("400");
    const open = html(
      createElement(OpenPositionPanel, {
        p: {
          dir: "LONG",
          entry: 20000,
          sl: 19900,
          stop0: 19900,
          contracts: 2,
          targets: [],
        } as never,
        contract: "NQ",
        openUsd: 850,
        openR: 0.5,
        mfe: 25,
        mae: 10,
        onStop: () => {},
        ladder: null,
        onBreakEven: () => {},
        onWiden: () => {},
        onCloseNow: () => {},
      }),
    );
    expect(open).not.toMatch(AMOUNT);
    expect(open).toContain("+0.50R");
    const pending = html(
      createElement(PendingOrderPanel, {
        o: {
          dir: "LONG",
          type: "limit",
          price: 19950,
          sl: 19900,
          targets: [],
          contracts: 2,
        } as never,
        spec: CONTRACTS.NQ,
        maxQty: 7,
        sizeErr: "",
        onSize: () => {},
        onStop: () => {},
        ladder: null,
        onCancel: () => {},
      }),
    );
    expect(pending).not.toMatch(AMOUNT);
  });
});

describe("amount formatting is always privacy aware", () => {
  it("every component that formats money also reads the privacy switch", () => {
    const root = new URL("../src/", import.meta.url);
    const open = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) => {
        const source = readFileSync(new URL(file, root), "utf8");
        return (
          /\b(fmtMoney|propMoney)\b/.test(source) &&
          !/usePrivacy|MonetaryValue|useMoney|privacy/.test(source)
        );
      });
    expect(open).toEqual([]);
  });
});
