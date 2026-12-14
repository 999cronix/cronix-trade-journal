import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-trade-gates-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, tradePlans } = await import("../src/db");
const { eq } = await import("drizzle-orm");
const { planValues, toPlan } = await import("../src/server/plans");
const { mindGate, MIND_QUESTIONS } = await import("../src/lib/plan-mind");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const NOW = "2026-10-12T10:00:00.000Z";
const yes = Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "yes"]));
const stored = (id: string, set: Partial<typeof tradePlans.$inferInsert>) => {
  db.insert(tradePlans)
    .values({
      id,
      symbol: "ETH",
      direction: "short",
      plannedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    })
    .run();
  db.update(tradePlans).set(set).where(eq(tradePlans.id, id)).run();
  return toPlan(db.select().from(tradePlans).where(eq(tradePlans.id, id)).get()!);
};

describe("WB-16 answers in mind_json", () => {
  it("stores v as the number 2 and reads it back, answers survive a reload", () => {
    const set = planValues({ mind: { v: "2", ...yes, fomo: "no" } });
    expect(JSON.parse(set.mindJson!)).toMatchObject({ v: 2, criteria: "yes", fomo: "no" });
    const plan = stored("g-1", set);
    expect(plan.mind).toMatchObject({ v: "2", fomo: "no" });
    expect(mindGate(plan).no).toEqual(["fomo"]);
  });

  it("rejects a version other than 2 and unknown question ids", () => {
    expect(() => planValues({ mind: { v: "3" } })).toThrow();
    expect(() => planValues({ mind: { bogus: "yes" } })).toThrow();
  });

  it("keeps the open-risk answer and old plans untouched", () => {
    expect(() => planValues({ mind: { v: "2", "open-risk": "yes" } })).not.toThrow();
    expect(stored("g-old", { mindJson: JSON.stringify({ fomo: "ok" }) }).mind).toEqual({
      fomo: "ok",
    });
  });
});

describe("WB-17 add check log", () => {
  it("saves and reads back the log", () => {
    const entry = {
      at: NOW,
      kind: "add",
      answers: { thesis: true, profit: false },
      allowed: false,
    };
    const set = planValues({ addChecks: [entry] });
    expect(stored("g-add", set).addChecks).toEqual([entry]);
  });

  it("rejects a malformed log", () => {
    expect(() => planValues({ addChecks: [{ at: 1 }] })).toThrow();
    expect(() => planValues({ addChecks: "x" })).toThrow();
  });
});
