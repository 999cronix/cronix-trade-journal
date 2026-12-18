import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReplayClock, replayTickMs } from "@/hooks/use-replay-playback";

describe("replayTickMs", () => {
  it("keeps the replay speeds: 700 ms / speed, rounded", () => {
    expect(replayTickMs(1)).toBe(700);
    expect(replayTickMs(0.5)).toBe(1400);
    expect(replayTickMs(2)).toBe(350);
    expect(replayTickMs(5)).toBe(140);
    expect(replayTickMs(10)).toBe(70);
  });
});

describe("createReplayClock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ticks once per interval and reports running state changes", () => {
    const tick = vi.fn();
    const changes: boolean[] = [];
    const clock = createReplayClock(tick, (r) => changes.push(r));
    clock.start(1);
    expect(clock.running()).toBe(true);
    vi.advanceTimersByTime(2100);
    expect(tick).toHaveBeenCalledTimes(3);
    clock.stop();
    vi.advanceTimersByTime(5000);
    expect(tick).toHaveBeenCalledTimes(3);
    expect(clock.running()).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it("restarting at another speed replaces the timer instead of stacking", () => {
    const tick = vi.fn();
    const clock = createReplayClock(tick, () => {});
    clock.start(1);
    clock.start(10);
    vi.advanceTimersByTime(700);
    expect(tick).toHaveBeenCalledTimes(10);
    clock.dispose();
  });

  it("toggle starts and stops", () => {
    const clock = createReplayClock(
      () => {},
      () => {},
    );
    clock.toggle(1);
    expect(clock.running()).toBe(true);
    clock.toggle(1);
    expect(clock.running()).toBe(false);
  });

  it("dispose clears the timer without notifying (unmount)", () => {
    const tick = vi.fn();
    const changes: boolean[] = [];
    const clock = createReplayClock(tick, (r) => changes.push(r));
    clock.start(1);
    clock.dispose();
    vi.advanceTimersByTime(5000);
    expect(tick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(changes).toEqual([true]);
  });

  it("a tab that goes hidden stops the replay; nothing happens while stopped", () => {
    const tick = vi.fn();
    const clock = createReplayClock(tick, () => {});
    clock.start(1);
    clock.onHidden();
    expect(clock.running()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(tick).not.toHaveBeenCalled();
    clock.onHidden(); // no-op when already stopped
    expect(clock.running()).toBe(false);
  });
});
