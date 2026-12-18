import { describe, expect, it } from "vitest";
import { STATUS_LOG_MAX, pushStatus } from "../src/lib/backtest-status-log";

describe("pushStatus", () => {
  it("keeps the newest message first and ignores empty ones", () => {
    let log = pushStatus([], "Limit ausgeführt @ 100", 1);
    log = pushStatus(log, "", 2);
    log = pushStatus(log, "TP1 erreicht", 3);
    expect(log.map((e) => e.text)).toEqual(["TP1 erreicht", "Limit ausgeführt @ 100"]);
  });

  it("does not repeat the same message twice in a row and skips the loading note", () => {
    let log = pushStatus([], "Lädt…", 1);
    log = pushStatus(log, "Ende der Kursdaten erreicht.", 2);
    log = pushStatus(log, "Ende der Kursdaten erreicht.", 3);
    expect(log).toHaveLength(1);
  });

  it("keeps only the last messages", () => {
    let log: ReturnType<typeof pushStatus> = [];
    for (let i = 0; i < STATUS_LOG_MAX + 5; i++) log = pushStatus(log, `m${i}`, i);
    expect(log).toHaveLength(STATUS_LOG_MAX);
    expect(log[0]!.text).toBe(`m${STATUS_LOG_MAX + 4}`);
  });
});
