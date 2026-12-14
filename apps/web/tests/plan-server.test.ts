import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-plan-server-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, accounts, tradePlans } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { planValues, toPlan } = await import("../src/server/plans");
const { MIND_QUESTIONS } = await import("../src/lib/plan-mind");
const { PATCH } = await import("../src/app/api/plans/[id]/route");
const { POST: execute } = await import("../src/app/api/plans/[id]/execute/route");

db.insert(accounts)
  .values({ id: "test", name: "Test", kind: "manual", createdAt: "2026-01-01" })
  .run();

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const NOW = "2026-10-12T10:00:00.000Z";
const makePlan = (id: string, extra: Partial<typeof tradePlans.$inferInsert> = {}) =>
  db
    .insert(tradePlans)
    .values({
      id,
      symbol: "NQ",
      direction: "long",
      plannedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      ...extra,
    })
    .run();

const json = (body: unknown) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const patch = (id: string, body: unknown) =>
  PATCH(new Request(`http://localhost/api/plans/${id}`, { method: "PATCH", ...json(body) }), {
    params: Promise.resolve({ id }),
  });
const run = (id: string, body: unknown) =>
  execute(
    new Request(`http://localhost/api/plans/${id}/execute`, { method: "POST", ...json(body) }),
    {
      params: Promise.resolve({ id }),
    },
  );
const fills = {
  accountId: "test",
  executions: [{ symbol: "NQ", side: "buy", quantity: 1, price: 100, fee: 0, executedAt: NOW }],
};
const allAnswers = () => Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "checked"]));
const executionCount = () =>
  (db.$client.prepare("SELECT COUNT(*) AS n FROM executions").get() as { n: number }).n;

describe("planValues", () => {
  it("mirrors the first target into the legacy target column", () => {
    const set = planValues({ targets: [{ price: 5 }, { price: 9 }] });
    expect(set.target).toBe(5);
    expect(JSON.parse(set.targetsJson as string)).toEqual([{ price: 5 }, { price: 9 }]);
  });

  it("rejects mind answers for unknown questions", () => {
    expect(() => planValues({ mind: { bogus: "x" } })).toThrow();
  });
});

describe("toPlan", () => {
  it("shows the legacy target as TP1 on a plan without a target list", () => {
    makePlan("legacy", { target: 100 });
    const row = db.select().from(tradePlans).where(eq(tradePlans.id, "legacy")).get();
    expect(toPlan(row!).targets).toEqual([{ price: 100 }]);
  });
});

describe("PATCH status transitions", () => {
  it("rejects a missed status without a reason and accepts it with one", async () => {
    makePlan("p-reason");
    expect((await patch("p-reason", { status: "missed" })).status).toBe(400);
    expect((await patch("p-reason", { status: "missed", outcomeReason: "chased" })).status).toBe(
      200,
    );
  });
});

describe("POST /execute mind gate", () => {
  it("rejects execution with no mind answers and records no fills", async () => {
    makePlan("p-gate", { accountId: "test" });
    const before = executionCount();
    expect((await run("p-gate", fills)).status).toBe(400);
    expect(executionCount()).toBe(before);
  });

  it("rejects whitespace-only answers", async () => {
    makePlan("p-blank", { accountId: "test" });
    const mind = Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "   "]));
    await patch("p-blank", { mind });
    expect((await run("p-blank", fills)).status).toBe(400);
  });

  it("accepts execution once every question is answered", async () => {
    makePlan("p-ok", { accountId: "test" });
    expect((await patch("p-ok", { mind: allAnswers() })).status).toBe(200);
    const before = executionCount();
    expect((await run("p-ok", fills)).status).toBe(200);
    expect(executionCount()).toBeGreaterThan(before);
  });
});

describe("finished plans and trimmed mind questions", () => {
  it("ready:true stamps readyAt and ready:false clears it", () => {
    expect(planValues({ ready: true }).readyAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(planValues({ ready: false }).readyAt).toBeNull();
    expect(() => planValues({ ready: "yes" })).toThrow();
  });
  it("drops stored answers to questions that no longer exist", () => {
    makePlan("old-mind", { mindJson: JSON.stringify({ state: "tired", fomo: "no" }) });
    const row = db.select().from(tradePlans).where(eq(tradePlans.id, "old-mind")).get()!;
    expect(toPlan(row).mind).toEqual({ fomo: "no" });
  });
});
