// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { defaultRulebook, type RulebookPayload } from "../src/lib/rulebook";

const state = vi.hoisted(() => ({ payload: null as RulebookPayload | null }));
vi.mock("@/lib/use-rulebook", () => ({
  useRulebook: () => ({ data: state.payload, refresh: () => {} }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as never),
}));
const { Rulebook } = await import("../src/components/rulebook");
const { RuleChecks } = await import("../src/components/plans/rule-checks");

const payload = (over: Partial<RulebookPayload["status"]> = {}): RulebookPayload => ({
  rulebook: defaultRulebook(),
  status: {
    equity: 20000,
    initialBalance: 20000,
    drawdown: { level: "none", ddPct: 0, ratio: 0, message: "" },
    raise: {
      months: 4,
      netPnl: 100,
      documented: 31,
      equity: 20000,
      initialBalance: 20000,
      followedShare: 0.8,
      tradesSince: 40,
      streak: 12,
      afterLosses: { broke: 1, of: 3 },
      brokenWeek: 0,
    },
    positions: [],
    readyPlans: [],
    window: {
      active: false,
      left: 0,
      total: 2,
      kind: null,
      reference: null,
      allowed: null,
      warnings: [],
      message: "",
    },
    bigWeek: null,
    lowWr: { active: false, winRatePct: null, sample: 0, targetRiskPct: 1, message: "" },
    rules: { weekGain: null, streakLoss: null, correlated: null },
    weekGainActive: false,
    eventDay: false,
    ...over,
  },
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.payload = payload();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (node: ReturnType<typeof createElement>) => act(async () => root.render(node));

it("/rules renders the six anchors, the life-fit block and Notes for the AI", async () => {
  await render(createElement(TooltipProvider, null, createElement(Rulebook)));
  for (const id of ["WB-01", "WB-02", "WB-03", "WB-04", "WB-05", "WB-06"])
    expect(container.querySelector(`#${id}`), id).toBeTruthy();
  expect(container.textContent).toContain("Trading window & life fit");
  expect(container.textContent).toContain("Notes for the AI");
  expect(container.textContent).toContain("7 losses in a row = −6.8 %, 10 = −9.6 %");
  expect(container.textContent).not.toContain("Stefan's rule: 0.5% to 1.0%");
});

const checks = (riskUsd: number | null, extra: Record<string, unknown> = {}) =>
  createElement(RuleChecks, {
    symbol: "ETHUSDT",
    direction: "short",
    riskUsd,
    accountId: null,
    override: "",
    onOverride: () => {},
    onSplit: () => {},
    ...extra,
  });

it("a plan at 1.5% shows the cap warning and the override field, 0.8% shows neither", async () => {
  await render(checks(300));
  expect(container.textContent).toContain("Risk 1.5% is above your 1% cap");
  expect(container.textContent).toContain("Execute is locked");
  expect(container.querySelector("input")).toBeTruthy();
  await render(checks(160));
  expect(container.textContent).not.toContain("above your");
  expect(container.querySelector("input")).toBeNull();
});

it("a second crypto short next to an open one offers the 50/50 split (B-118)", async () => {
  state.payload = payload({
    positions: [{ symbol: "BTCUSDT", direction: "short", riskUsd: 100 }],
  });
  const split = vi.fn();
  await render(checks(100, { onSplit: split }));
  expect(container.textContent).toContain("This is one bet. Size it as one.");
  const button = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("Split risk 50/50"),
  );
  expect(button).toBeTruthy();
  await act(async () => button!.click());
  expect(split).toHaveBeenCalledWith(100);
  // an opposite direction is a different bet
  await render(checks(100, { direction: "long" }));
  expect(container.textContent).not.toContain("This is one bet");
});
