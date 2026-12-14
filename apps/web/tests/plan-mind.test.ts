import { describe, it, expect } from "vitest";
import { MIND_QUESTIONS, mindGate } from "@/lib/plan-mind";

const allAnswers = () => Object.fromEntries(MIND_QUESTIONS.map((q) => [q.id, "yes, checked"]));

describe("MIND_QUESTIONS", () => {
  it("has at least six kebab-case ids", () => {
    expect(MIND_QUESTIONS.length).toBeGreaterThanOrEqual(6);
    const ids = MIND_QUESTIONS.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});

describe("mindGate", () => {
  it("stays closed while questions are unanswered", () => {
    const gate = mindGate({ mind: {}, mindSkip: "" });
    expect(gate.ok).toBe(false);
    expect(gate.open).toHaveLength(MIND_QUESTIONS.length);
  });

  it("opens when every question is answered", () => {
    expect(mindGate({ mind: allAnswers(), mindSkip: "" }).ok).toBe(true);
  });

  it("treats a whitespace-only answer as unanswered", () => {
    const mind = allAnswers();
    const firstId = MIND_QUESTIONS[0]?.id ?? "";
    mind[firstId] = "   ";
    const gate = mindGate({ mind, mindSkip: "" });
    expect(gate.ok).toBe(false);
    expect(gate.open).toEqual([firstId]);
  });

  it("opens with a skip reason", () => {
    expect(mindGate({ mind: {}, mindSkip: "news" }).ok).toBe(true);
  });
});
