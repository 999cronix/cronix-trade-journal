import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCursorSaver } from "../src/lib/backtest-cursor-saver";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const setup = (save = vi.fn(async () => {})) => {
  const errors: (string | null)[] = [];
  const saver = createCursorSaver({ delayMs: 1200, save, onError: (m) => errors.push(m) });
  return { saver, save, errors };
};

describe("createCursorSaver", () => {
  it("saves only the last position after the debounce", () => {
    const { saver, save } = setup();
    saver.push("s1", { cursorAt: 1, timeframe: "5m" });
    saver.push("s1", { cursorAt: 2, timeframe: "5m" });
    vi.advanceTimersByTime(1200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("s1", { cursorAt: 2, timeframe: "5m" });
  });

  it("flush saves the pending position at once (leaving the page) and never twice", async () => {
    const { saver, save } = setup();
    saver.push("s1", { cursorAt: 5, timeframe: "1m" });
    await saver.flush();
    expect(save).toHaveBeenCalledWith("s1", { cursorAt: 5, timeframe: "1m" });
    vi.advanceTimersByTime(5000);
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("reports a failed save and clears the message after the next success", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const { saver, errors } = setup(save);
    saver.push("s1", { cursorAt: 1, timeframe: "5m" });
    await saver.flush();
    expect(errors).toEqual(["offline"]);
    saver.push("s1", { cursorAt: 2, timeframe: "5m" });
    await saver.flush();
    expect(errors).toEqual(["offline", null]);
  });

  it("cancel drops the pending save (the caller saves the position itself)", () => {
    const { saver, save } = setup();
    saver.push("s1", { cursorAt: 1, timeframe: "5m" });
    saver.cancel();
    vi.advanceTimersByTime(5000);
    expect(save).not.toHaveBeenCalled();
    expect(saver.last()).toEqual({ cursorAt: 1, timeframe: "5m" });
  });
});
