// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { defaultRulebook } from "../src/lib/rulebook";
import type { Confluence, PlanLevel, Reactions } from "../src/lib/plan-validator";
import type { PlanTarget } from "../src/lib/plan-lists";

const state = vi.hoisted(() => ({
  rulebook: null as unknown,
  posts: [] as unknown[][],
  wyckoff: {} as Record<string, { phase: string; backInside: boolean }>,
}));
vi.mock("@/lib/use-api", () => ({
  useApi: () => ({ data: null, error: null, loading: false, refresh: () => {} }),
  postJson: async (...args: unknown[]) => {
    state.posts.push(args);
    return {};
  },
}));
vi.mock("@/components/attachments", () => ({ Attachments: () => null }));
vi.mock("@/components/circuit-breaker", () => ({ CircuitBreaker: () => null }));
vi.mock("@/lib/use-rulebook", () => ({
  useRulebook: () => ({
    data: {
      rulebook: state.rulebook,
      status: { equity: null, positions: [], readyPlans: [], rules: {}, eventDay: null },
    },
    refresh: () => {},
  }),
}));
vi.mock("@/components/plans/market-rule-hints", () => ({
  useMarketRules: () => ({ data: { wyckoff: state.wyckoff }, refresh: () => {} }),
  MarketRuleHints: () => null,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as never),
}));
const fields = await import("../src/components/plans/stefan-plan-fields");

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.rulebook = defaultRulebook();
  state.wyckoff = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (node: Parameters<Root["render"]>[0]) =>
  act(() => root.render(createElement(TooltipProvider, null, node)));
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
const click = (el: Element) =>
  act(() => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

function Confluences({ initial, horizon }: { initial: Confluence[]; horizon: "daily" | "weekly" }) {
  const [items, setItems] = useState(initial);
  return createElement(fields.ConfluenceBlock, { items, horizon, onChange: setItems });
}

it("B-100: core and extra chips select, count and hint", () => {
  render(createElement(Confluences, { initial: [], horizon: "daily" }));
  expect(host.textContent).toContain("Lenses for context, not green lights.");
  expect(host.textContent).toContain("Core lenses");
  expect(host.textContent).toContain("Extras");
  click(button("Fibs"));
  expect(host.textContent).toContain("1 confluence stacked");
  expect(host.textContent).toContain("Fewer than 2 independent confluences");
  expect(host.textContent).toContain("Day trade without a kill zone / session open lens");
  click(button("Time (kill zone / session open)"));
  click(button("VWAP"));
  expect(host.textContent).toContain("3 confluences stacked");
  expect(host.textContent).not.toContain("Day trade without");
});

it("B-100: Time comes first on a day trade", () => {
  render(createElement(Confluences, { initial: [], horizon: "daily" }));
  const chips = [...host.querySelectorAll("button[aria-pressed]")].map((b) => b.textContent);
  expect(chips[0]).toBe("Time (kill zone / session open)");
});

it("WB-10: only Key S/R and FVG ask who is trapped; old text stays readable", () => {
  render(createElement(Confluences, { initial: ["old free text"], horizon: "weekly" }));
  expect(host.textContent).toContain("old free text");
  click(button("Fibs"));
  click(button("Key S/R"));
  click(button("FVG"));
  const placeholders = (name: string) =>
    (host.querySelector(`input[aria-label="${name} note"]`) as HTMLInputElement).placeholder;
  expect(placeholders("Key S/R")).toBe("Who is trapped here, and where do they exit? (032 p. 5)");
  expect(placeholders("FVG")).toBe(
    "Fresh or already tapped? Who is trapped here, and where do they exit? (032 p. 5, 036 p. 4)",
  );
  expect(placeholders("Fibs")).toBe("Note (optional)");
});

it("WB-10: a zone shows the one-liner and pQH / pQL are suggested", () => {
  const levels: PlanLevel[] = [{ label: "Pivot high", price: 100, priceTo: 103 }];
  render(
    createElement(fields.LevelsBlock, {
      levels,
      entry: 101,
      stop: null,
      backInside: false,
      onChange: () => {},
    }),
  );
  expect(host.textContent).toContain("Levels are areas, not lines (032 p. 3)");
  const options = [...host.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"));
  expect(options).toEqual(expect.arrayContaining(["pQH", "pQL"]));
});

it("WB-08: long at 80% warns, without range values nothing shows", () => {
  const props = {
    symbol: "BTCUSDT",
    direction: "long" as const,
    horizon: "daily" as const,
    plannedAt: "2026-10-12T10:00:00.000Z",
    accountId: null,
    entry: 68_000,
    tf: "1D",
    onChange: () => {},
  };
  render(createElement(fields.RangeBlock, { ...props, high: "70000", low: "60000" }));
  expect(host.textContent).toContain("Entry at 80% of range (Deep premium)");
  expect(host.textContent).toContain("Long in deep premium: no new longs by your rule");
  render(createElement(fields.RangeBlock, { ...props, high: "", low: "" }));
  expect(host.textContent).not.toContain("Entry at");
});

it("WB-09: the min R:R hint shows for crypto and not for NQ", () => {
  const props = {
    targets: [{ price: 96_400 }] as PlanTarget[],
    onChange: () => {},
    direction: "long" as const,
    accountId: null,
    entry: 95_000,
    stop: 94_000,
  };
  render(createElement(fields.TargetTools, { ...props, symbol: "BTCUSDT" }));
  expect(host.textContent).toContain("R:R 1.4 is below your minimum 2.0");
  render(createElement(fields.TargetTools, { ...props, symbol: "NQ" }));
  expect(host.textContent).not.toContain("below your minimum");
});

it("WB-09: Fill from swing adds the picked extension prices and keeps the manual ones", () => {
  const seen: PlanTarget[][] = [];
  render(
    createElement(fields.TargetTools, {
      targets: [{ price: 70, note: "mine" }],
      onChange: (t: PlanTarget[]) => seen.push(t),
      direction: "short",
      symbol: "NQ",
      accountId: null,
      entry: 90,
      stop: 95,
    }),
  );
  click(button("Fill from swing"));
  type(host.querySelector('input[aria-label="Swing point 0"]') as HTMLInputElement, "100");
  type(host.querySelector('input[aria-label="Swing point 1"]') as HTMLInputElement, "120");
  click(button("-1"));
  click(button("-2"));
  click(button("1.236"));
  click(button("Add as targets"));
  expect(seen).toHaveLength(1);
  expect(seen[0]!.map((t) => t.price)).toEqual([70, 80, 60]);
  expect(seen[0]![0]).toEqual({ price: 70, note: "mine" });
  expect(host.textContent).toContain("1 on the wrong side of the entry, left out.");
});

it("WB-14: a CVD read against the plan direction warns", () => {
  function Cvd() {
    const [value, setValue] = useState("");
    return createElement(fields.CvdField, { value, direction: "long", onChange: setValue });
  }
  render(createElement(Cvd));
  expect(host.textContent).not.toContain("points against");
  click(button("Upside failure"));
  expect(host.textContent).toContain("CVD read points against your long");
  click(button("None"));
  expect(host.textContent).not.toContain("points against");
});

it("B-102: Fill from my rulebook copies the written rules into the empty fields", () => {
  const rb = defaultRulebook();
  rb.contingencies = [
    { prompt: "If I realize mid-trade that I over-risked, I will…", rule: "cut to 0.5% at market" },
    {
      prompt: "If my stop gets taken and price keeps going against me, I will…",
      rule: "stop for the day",
    },
  ];
  state.rulebook = rb;
  const seen: Reactions[] = [];
  render(
    createElement(fields.MyHand, {
      reactions: { plus4r: "take 50%" },
      accountId: null,
      onChange: (r: Reactions) => seen.push(r),
    }),
  );
  expect(host.textContent).toContain("Never");
  click(button("Fill from my rulebook"));
  expect(seen[0]).toEqual({
    plus4r: "take 50%",
    over_risked: "cut to 0.5% at market",
    stop_taken: "stop for the day",
  });
});

it("WB-11: empty steps and management show the exit trigger hint", () => {
  render(createElement(fields.ExitHint, { steps: [], management: "" }));
  expect(host.textContent).toContain("No exit trigger written");
  render(createElement(fields.ExitHint, { steps: [], management: "50% at 1R" }));
  expect(host.textContent).toBe("");
});

it("B-130: the template button adds the three scenarios once", () => {
  const seen: unknown[][] = [];
  render(
    createElement(fields.ScenarioTemplateButton, {
      scenarios: [],
      onChange: (s: unknown[]) => seen.push(s),
    }),
  );
  click(button("Load 3-Scenario Intraday Template"));
  expect(seen[0]).toHaveLength(3);
});

const basePlan = (over: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    symbol: "BTCUSDT",
    direction: "long",
    status: "planned",
    accountId: null,
    playbookId: null,
    plannedAt: "2026-10-12T10:00:00.000Z",
    timeframe: "",
    entry: null,
    stop: null,
    target: null,
    size: null,
    riskAmount: null,
    thesis: "",
    confluences: ["PDH"],
    confluenceItems: ["PDH"],
    scenarios: [],
    invalidation: "",
    management: "",
    emotion: "",
    marketPhase: "",
    checked: [],
    tradeKey: null,
    followedPlan: null,
    review: "",
    title: "",
    horizon: "daily",
    setupType: "",
    indicators: "",
    targets: [],
    steps: [],
    mind: {},
    mindSkip: "",
    addChecks: [],
    outcomeReason: "",
    riskOverride: "",
    context: "",
    trigger: "",
    whatHappened: "",
    rangeHigh: null,
    rangeLow: null,
    rangeTf: "",
    levels: [],
    reactions: {},
    orderType: "",
    activation: "",
    alertsSet: false,
    cvdRead: "",
    readyAt: null,
    createdAt: "2026-10-12T10:00:00.000Z",
    updatedAt: "2026-10-12T10:00:00.000Z",
    ...over,
  }) as never;

it("WB-07: the editor opens an old plan and lists the blocks in Stefan's order", async () => {
  const { PlanEditor } = await import("../src/components/plans/plan-editor");
  render(
    createElement(PlanEditor, {
      plan: basePlan(),
      trade: null,
      rules: [],
      multipliers: {},
      playbooks: [],
      accounts: [],
      onSaved: () => {},
      onFinished: () => {},
      onDeleted: () => {},
    }),
  );
  const titles = [...host.querySelectorAll("section > div > h2")].map((h) => h.textContent);
  const order = [
    "Why this trade, in one sentence",
    "If … then …",
    "Levels & size",
    "Confluences",
    "Levels",
    "Range location",
    "Management",
    "Screenshots",
  ];
  expect(titles.filter((t) => order.includes(t ?? ""))).toEqual(order);
  expect(host.textContent).toContain("PDH");
});

it("WB-07: Finish without an invalidation is blocked and names the field", async () => {
  state.posts.length = 0;
  const { PlanEditor } = await import("../src/components/plans/plan-editor");
  render(
    createElement(PlanEditor, {
      plan: basePlan({ entry: 100, stop: 95, thesis: "Sweep into .618, long to the FVG." }),
      trade: null,
      rules: [],
      multipliers: {},
      playbooks: [],
      accounts: [],
      onSaved: () => {},
      onFinished: () => {},
      onDeleted: () => {},
    }),
  );
  click(button("Finish plan"));
  expect(host.textContent).toContain(
    "To finish the plan, fill in: Invalidation: the idea is wrong if…",
  );
  expect(state.posts).toHaveLength(0);
  expect(host.querySelector("textarea[aria-invalid=true]")).not.toBeNull();
});

it("B-118: a limit long into a Wyckoff markdown shows Stefan's warning", () => {
  state.wyckoff = { BTC: { phase: "markdown", backInside: false } };
  render(
    createElement(fields.OrderFields, {
      symbol: "BTCUSDT",
      direction: "long",
      orderType: "limit",
      activation: "",
      alertsSet: false,
      onChange: () => {},
    }),
  );
  expect(host.textContent).toContain(
    "Do not place blind limit longs into a potential HTF displacement",
  );
  render(
    createElement(fields.OrderFields, {
      symbol: "BTCUSDT",
      direction: "long",
      orderType: "market",
      activation: "",
      alertsSet: false,
      onChange: () => {},
    }),
  );
  expect(host.textContent).not.toContain("blind limit longs");
});

it("WB-42: back inside the old range offers the resistance cluster", () => {
  const seen: PlanLevel[][] = [];
  render(
    createElement(fields.LevelsBlock, {
      levels: [],
      entry: null,
      stop: null,
      backInside: true,
      onChange: (l: PlanLevel[]) => seen.push(l),
    }),
  );
  click(button("Add resistance cluster"));
  expect(seen[0]!.map((l) => l.label)).toEqual([".236 Fib", "Prev range high", "Prev range POC"]);
});

it("WB-12 / WB-13: the sheet shows My hand only for an executed plan and hints at missing alerts", () => {
  const plan = (over: Record<string, unknown>) =>
    basePlan({ reactions: { plus4r: "take 50%" }, ...over });
  render(createElement(fields.StefanSheet, { plan: plan({ status: "executed" }) }));
  expect(host.textContent).toContain("My hand");
  expect(host.textContent).toContain("take 50%");
  render(createElement(fields.StefanSheet, { plan: plan({ status: "planned" }) }));
  expect(host.textContent).toBe("");
  render(
    createElement(fields.StefanSheet, {
      plan: plan({
        readyAt: "2020-01-01T00:00:00.000Z",
        orderType: "oco",
        activation: "after the SFP",
      }),
    }),
  );
  expect(host.textContent).toContain("OCO");
  expect(host.textContent).toContain("No alerts set for more than an hour.");
  render(
    createElement(fields.StefanSheet, {
      plan: plan({
        readyAt: "2020-01-01T00:00:00.000Z",
        orderType: "oco",
        alertsSet: true,
      }),
    }),
  );
  expect(host.textContent).not.toContain("No alerts set");
});

it("WB-17: the add check shows what the plan allows and where the add price stands", async () => {
  const { AddCheck } = await import("../src/components/plans/add-check");
  render(
    createElement(AddCheck, {
      kind: "add",
      direction: "long",
      avgEntry: 100,
      quantity: 1,
      stop: 90,
      target: 130,
      perPoint: 1,
      originalRisk: 10,
      minRr: null,
      addAfterR: 1.5,
      onClose: () => {},
      onLog: async () => {},
    }),
  );
  const text = () => document.body.textContent ?? "";
  expect(text()).toContain("Your plan allows an add after +1.5R");
  const price = document.body.querySelector("input") as HTMLInputElement;
  type(price, "112");
  expect(text()).toContain("At this price: 1.2R");
  expect(text()).toContain("Below the profit your plan names before an add.");
});
