import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-reflection-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, accounts, trades } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { GET, PUT } = await import("../src/app/api/reflection/route");

db.insert(accounts)
  .values({ id: "test", name: "Test", kind: "manual", createdAt: "2026-01-01" })
  .run();

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

// 2026-W42 is Monday 12 to Sunday 18 October 2026
const WEEK = "2026-W42";
const addTrade = (key: string, day: string, netPnl: number, extra: Record<string, unknown> = {}) =>
  db
    .insert(trades)
    .values({
      key,
      accountId: "test",
      symbol: "NQ",
      direction: "long",
      status: netPnl > 0 ? "win" : "loss",
      openedAt: `${day}T13:00:00.000Z`,
      closedAt: `${day}T13:10:00.000Z`,
      quantity: 1,
      openQuantity: 0,
      avgEntry: 100,
      avgExit: 101,
      grossPnl: netPnl,
      fees: 0,
      netPnl,
      executionCount: 2,
      executionIdsJson: "[]",
      exitsJson: "[]",
      ...extra,
    })
    .run();
addTrade("a", "2026-10-12", -10, { mistakesJson: '["Revenge","Moved stop"]' });
addTrade("b", "2026-10-13", -10, { mistakesJson: '["Revenge"]' });
addTrade("c", "2026-10-14", 5, { followedPlan: true, rating: 5, tagsJson: '["breakout"]' });

const get = async (period = WEEK) => {
  const res = await GET(new Request(`http://localhost/api/reflection?period=${period}`));
  return { status: res.status, body: await res.json() };
};
const put = async (body: unknown) => {
  const res = await PUT(
    new Request("http://localhost/api/reflection", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, body: await res.json() };
};
const tags = (key: string) =>
  JSON.parse(db.select().from(trades).where(eq(trades.key, key)).get()!.tagsJson ?? "[]");

describe("GET /api/reflection", () => {
  it("shows exactly 3 questions with facts from the week's trades", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.questions.map((q: { key: string }) => q.key)).toEqual([
      "att_fail",
      "att_excuses",
      "att_opinions",
    ]);
    const excuses = body.questions[1];
    expect(excuses.fact).toBe("2 of 2 loss trades without a note");
    expect(body.topLeak).toEqual({ tag: "Revenge", count: 2 });
    expect(body.suggestedBest).toBe("c");
    expect(body.trades).toHaveLength(3);
  });
  it("shows a different trio the next week and rejects a bad week", async () => {
    const next = await get("2026-W43");
    expect(next.body.questions[0].key).not.toBe("att_fail");
    expect((await get("2026-W99")).status).toBe(400);
  });
});

describe("PUT /api/reflection", () => {
  it("keeps an answer after reload", async () => {
    const saved = await put({
      scope: "week",
      period: WEEK,
      key: "att_excuses",
      choice: "yes",
      answer: "Blamed the news",
    });
    expect(saved.status).toBe(200);
    // a second save updates the same row instead of adding one
    await put({ scope: "week", period: WEEK, key: "att_excuses", choice: "no" });
    const { body } = await get();
    expect(body.entries.att_excuses).toEqual({ answer: "Blamed the news", choice: "no" });
    expect(db.$client.prepare("SELECT COUNT(*) AS n FROM reflection_entries").get()).toEqual({
      n: 1,
    });
  });
  it("rejects bad scope, period, key and choice", async () => {
    const base = { scope: "week", period: WEEK, key: "att_fail" };
    expect((await put({ ...base, scope: "year" })).status).toBe(400);
    expect((await put({ ...base, period: "2026-13" })).status).toBe(400);
    expect((await put({ ...base, key: "made_up" })).status).toBe(400);
    expect((await put({ ...base, choice: "maybe" })).status).toBe(400);
    expect((await put({ ...base, choice: "yes", answer: 5 })).status).toBe(400);
    expect((await put({ ...base, key: "action", choice: "yes" })).status).toBe(400);
  });
  it("stores a leak chip, and no leak is fine", async () => {
    expect(
      (await put({ scope: "week", period: WEEK, key: "leak_name", choice: "avenger" })).status,
    ).toBe(200);
    expect((await get()).body.entries.leak_name.choice).toBe("avenger");
    expect(
      (await put({ scope: "week", period: WEEK, key: "leak_name", choice: "nobody" })).status,
    ).toBe(400);
    expect(
      (await put({ scope: "week", period: WEEK, key: "leak_name", choice: null })).status,
    ).toBe(200);
    expect((await get()).body.entries.leak_name.choice).toBeNull();
  });
  it("tags the best execution and moves the tag when the choice changes", async () => {
    await put({ scope: "week", period: WEEK, key: "best_trade", choice: "c" });
    expect(tags("c")).toEqual(["breakout", "best-execution"]);
    await put({ scope: "week", period: WEEK, key: "best_trade", choice: "b" });
    expect(tags("c")).toEqual(["breakout"]);
    expect(tags("b")).toEqual(["best-execution"]);
    expect(
      (await put({ scope: "week", period: WEEK, key: "best_trade", choice: "ghost" })).status,
    ).toBe(400);
    await put({ scope: "week", period: WEEK, key: "best_trade", choice: null });
    expect(tags("b")).toEqual([]);
  });
  it("shows last week's action", async () => {
    await put({ scope: "week", period: "2026-W41", key: "action", answer: "Set stop alerts" });
    expect((await get()).body.lastAction).toBe("Set stop alerts");
  });
});

describe("answers never reach the AI (WB-26, WB-43 b)", () => {
  const SRC = join(__dirname, "../src");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  it("no AI route, prompt builder or mentor module touches the reflection data", () => {
    const ai = [
      ...files(join(SRC, "app/api/ai")),
      ...["server/ai.ts", "server/mentor.ts", "server/ai-cache.ts", "server/ai-ollama.ts"].map(
        (f) => join(SRC, f),
      ),
      ...[
        "weekly-facts.ts",
        "mentor-tasks.ts",
        "mentor-signals.ts",
        "mentor-learning.ts",
        "mentor-check.ts",
      ].map((f) => join(SRC, "lib", f)),
    ];
    expect(ai.length).toBeGreaterThan(8);
    const touching = ai.filter((f) =>
      /reflectionEntries|reflection_entries|server\/reflection|lib\/reflection|api\/reflection/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(touching).toEqual([]);
  });
  it("the weekly review prompt facts do not contain an answer", async () => {
    await put({
      scope: "week",
      period: WEEK,
      key: "plant_plan",
      choice: "yes",
      answer: "SECRET-ANSWER",
    });
    const { weeklyFacts, processFacts } = await import("../src/lib/weekly-facts");
    const { disciplineReport } = await import("../src/lib/discipline");
    const facts = [
      weeklyFacts("a", "b", disciplineReport([]), 0),
      ...processFacts({ entryTypes: [], waitedTargetPct: 80, noTradeDaysWaited: 0 }),
    ].join("\n");
    expect(facts).not.toContain("SECRET-ANSWER");
  });
});
