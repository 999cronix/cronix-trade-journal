// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { defaultRulebook } from "../src/lib/rulebook";

vi.mock("@/lib/use-rulebook", () => ({
  useRulebook: () => ({ data: { rulebook: defaultRulebook() }, refresh: () => {} }),
}));
const { MindQuestions } = await import("../src/components/plans/mind-questions");

let container: HTMLDivElement;
let root: Root;
const skipped: string[] = [];
const latest = { mind: {} as Record<string, string> };

function Harness({ initial }: { initial: Record<string, string> }) {
  const [state, setState] = useState({ mind: initial, mindSkip: "" });
  latest.mind = state.mind;
  return createElement(MindQuestions, {
    ...state,
    onChange: setState,
    onSkipTrade: (reason: string) => skipped.push(reason),
  });
}
const render = (initial: Record<string, string> = {}) =>
  act(async () => root.render(createElement(Harness, { initial })));
const press = (group: string, label: "Yes" | "No") =>
  act(async () => {
    const g = [...container.querySelectorAll('[role="group"]')].find((el) =>
      el.getAttribute("aria-label")?.includes(group),
    );
    [...g!.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
  });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  skipped.length = 0;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("stores Yes/No answers with v 2 and offers Skip this trade after a No", async () => {
  await render();
  expect(container.textContent).not.toContain("Skip this trade");
  await press("FOMO", "Yes");
  expect(latest.mind).toEqual({ v: "2", fomo: "yes" });
  await press("last 3 trades", "No");
  expect(latest.mind["would-take-anyway"]).toBe("no");
  expect(container.textContent).toContain("Would not take it without my last 3 trades");
  const skip = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Skip this trade",
  );
  await act(async () => skip!.click());
  expect(skipped).toEqual(["Would not take it without my last 3 trades"]);
});

it("shows an old free-text answer as a hint and starts clean on the first Yes", async () => {
  await render({ fomo: "no chase, waited for the retest" });
  expect(container.textContent).toContain("Earlier answer: no chase, waited for the retest");
  await press("criteria", "Yes");
  expect(latest.mind).toEqual({ v: "2", criteria: "yes" });
});
