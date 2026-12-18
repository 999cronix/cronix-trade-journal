import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTimerBag } from "@/lib/timer-bag";

describe("createTimerBag", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs a scheduled callback once", () => {
    const bag = createTimerBag();
    const fn = vi.fn();
    bag.later(fn);
    vi.runAllTimers();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("drops everything still waiting when cleared (unmount)", () => {
    const bag = createTimerBag();
    const fn = vi.fn();
    bag.later(fn);
    bag.later(fn, 50);
    bag.clear();
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
  });

  it("keeps working after a clear and forgets finished timers", () => {
    const bag = createTimerBag();
    const fn = vi.fn();
    bag.later(() => {});
    vi.runAllTimers();
    expect(bag.size()).toBe(0);
    bag.clear();
    bag.later(fn);
    vi.runAllTimers();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
