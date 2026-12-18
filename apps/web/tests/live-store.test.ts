// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, memo, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createLiveStore, useStableHandlers } from "@/hooks/use-live-store";
import { Live } from "@/components/backtest/live-value";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("createLiveStore", () => {
  it("tells every subscriber on publish and stops after unsubscribe", () => {
    const store = createLiveStore();
    const a = vi.fn();
    const b = vi.fn();
    const offA = store.subscribe(a);
    store.subscribe(b);
    store.publish();
    offA();
    store.publish();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });
});

describe("live values in the React tree", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  /** A replay step with all the real moving parts: a ref value, a store, a Live reader. */
  function setup() {
    const store = createLiveStore();
    const price = { v: 100 };
    const renders = { parent: 0, toolbar: 0, live: 0 };
    let bump = () => {};
    const Toolbar = memo(function Toolbar({ label, onGo }: { label: string; onGo: () => void }) {
      renders.toolbar++;
      return createElement("button", { onClick: onGo }, label);
    });
    function Parent() {
      renders.parent++;
      const [, setN] = useState(0);
      bump = () => setN((n) => n + 1);
      const handlers = useStableHandlers({ onGo: () => price.v });
      return createElement(
        "div",
        null,
        createElement(Toolbar, { label: "go", onGo: handlers.onGo }),
        createElement(Live<number>, {
          store,
          read: () => price.v,
          children: (v: number): ReactNode => {
            renders.live++;
            return createElement("span", { id: "price" }, String(v));
          },
        }),
      );
    }
    act(() => root.render(createElement(Parent)));
    const step = (to: number) => {
      price.v = to;
      act(() => store.publish());
    };
    return {
      renders,
      step,
      bump: () => act(() => bump()),
      text: () => host.querySelector("#price")!.textContent,
    };
  }

  it("a replay step re-renders only the live reader, not the parent or the memoised toolbar", () => {
    const t = setup();
    expect(t.renders).toEqual({ parent: 1, toolbar: 1, live: 1 });
    t.step(101);
    t.step(102);
    t.step(103);
    expect(t.text()).toBe("103");
    expect(t.renders).toEqual({ parent: 1, toolbar: 1, live: 4 });
  });

  it("a publish without a visible change renders nothing", () => {
    const t = setup();
    t.step(100);
    t.step(100);
    expect(t.renders.live).toBe(1);
  });

  it("a parent render keeps the memoised toolbar (handlers stay the same function)", () => {
    const t = setup();
    t.bump();
    t.bump();
    expect(t.renders.parent).toBe(3);
    expect(t.renders.toolbar).toBe(1);
  });
});

describe("useStableHandlers", () => {
  it("returns the same function identities on every render and forwards arguments and results", () => {
    const seen: ((n: number) => number)[] = [];
    let setK = (_: number) => {};
    function Probe() {
      const [k, set] = useState(1);
      setK = set;
      const h = useStableHandlers({ times: (n: number) => n * k });
      seen.push(h.times);
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(createElement(Probe)));
    act(() => setK(3));
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]!(5)).toBe(15); // k = 3 from the latest render
    act(() => root.unmount());
  });
});
