// PKG-25: the rules added from article 036 and the two private cards on the Learn page.
import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateCurriculum } from "../src/lib/curriculum";
import { MISTAKE_TAGS } from "../src/lib/inline-review";
import { reviewDue, switchNeedsConfirm } from "../src/lib/learn";
import { isPredictionQuestion } from "../src/lib/mentor-check";
import { LEVEL_LABELS, NOTE_PLACEHOLDER } from "../src/lib/plan-validator";
import { defaultRulebook, lowWrState, sanitizeRulebook } from "../src/lib/rulebook";
import { EMOTIONS } from "../src/lib/trade-plan";
import { suggestWeekTypes, weekHints } from "../src/lib/week-plan";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
const prompts: string[] = [];
vi.mock("../src/server/ai", async (original) => ({
  ...(await original<typeof import("../src/server/ai")>()),
  runAi: async (prompt: string) => {
    prompts.push(prompt);
    return "<answer>Next: wait for your level.</answer>";
  },
}));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-pkg25-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db } = await import("../src/db");
const { GET, POST } = await import("../src/app/api/workspace/[resource]/route");
const { runMentor, MENTOR_SYSTEM } = await import("../src/server/mentor");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const src = (file: string) => readFileSync(join(__dirname, "../src", file), "utf8");

/** `wins` winners among `total` decided trades, newest last. */
const trades = (wins: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({
    status: i < total - wins ? "loss" : "win",
    closedAt: `2026-08-01T${String(i).padStart(2, "0")}:00:00.000Z`,
  }));

describe("WB-05: rolling low win rate", () => {
  const on = () => {
    const rb = defaultRulebook();
    rb.learning = true;
    rb.lowWrWindow.enabled = true;
    return rb;
  };

  it("is off by default", () => {
    const rb = defaultRulebook();
    expect(rb.lowWrWindow).toEqual({
      enabled: false,
      lookbackTrades: 10,
      minWrPct: 35,
      cutPct: 50,
    });
    expect(lowWrState(rb, trades(0, 10)).active).toBe(false);
  });

  it("halves 0.5% to 0.25% at 3 wins of 10", () => {
    const s = lowWrState(on(), trades(3, 10));
    expect(s).toMatchObject({ active: true, winRatePct: 30, sample: 10, targetRiskPct: 0.25 });
    expect(s.message).toBe(
      "Low-WR environment (30% over last 10 trades): cut risk by 50% (target 0.25%) until win rate recovers (036 p. 1).",
    );
  });

  it("ends at 4 of 10 and needs a full sample of decided trades", () => {
    expect(lowWrState(on(), trades(4, 10)).active).toBe(false);
    const noise = [
      { status: "breakeven", closedAt: "2026-08-02T00:00:00.000Z" },
      { status: "open", closedAt: null },
    ];
    expect(lowWrState(on(), [...trades(0, 9), ...noise])).toMatchObject({
      active: false,
      sample: 9,
    });
  });

  it("looks only at the newest trades by close time", () => {
    const old = Array.from({ length: 10 }, () => ({
      status: "win",
      closedAt: "2026-01-01T00:00:00.000Z",
    }));
    expect(lowWrState(on(), [...trades(0, 10), ...old]).active).toBe(true);
  });

  it("validates the stored settings and fills them in for old rulebooks", () => {
    const base = defaultRulebook();
    expect(sanitizeRulebook({ streak: 4 }, base).value.lowWrWindow).toEqual(base.lowWrWindow);
    const ok = { enabled: true, lookbackTrades: 20, minWrPct: 40, cutPct: 50 };
    expect(sanitizeRulebook({ lowWrWindow: ok }, base).value.lowWrWindow).toEqual(ok);
    const bad = sanitizeRulebook({ lowWrWindow: { ...ok, lookbackTrades: 0 } }, base);
    expect(bad.errors).toHaveLength(1);
    expect(bad.value.lowWrWindow).toEqual(base.lowWrWindow);
  });
});

describe("WB-24: first days of a new month", () => {
  it("suggests month end when the month turned on a weekend", () => {
    // 2026-08-01 was a Saturday: Monday is already the 3rd
    expect(suggestWeekTypes("2026-08-03", [])).toEqual(["month_end"]);
    expect(suggestWeekTypes("2026-08-10", [])).toEqual([]);
  });

  it("names the raid on the 2nd to 4th", () => {
    expect(weekHints(["month_end"]).map((h) => h.text)).toEqual([
      "No bottom or top is confirmed until a proper Weekly and Monthly close; watch for the post-close pWH / pMH raid on the 2nd, 3rd or 4th of the new month (036 p. 7).",
    ]);
  });
});

describe("labels, emotions and mistakes", () => {
  it("offers the new level labels and placeholders", () => {
    for (const label of ["nPOC", "Flat bottom", "Flat top", "Gann 0.75", "Gann 0.5", "Gann 0.25"])
      expect(LEVEL_LABELS).toContain(label);
    expect(NOTE_PLACEHOLDER.FVG).toBe(
      "Fresh or already tapped? Who is trapped here, and where do they exit? (032 p. 5, 036 p. 4)",
    );
    expect(NOTE_PLACEHOLDER["Gann quarters"]).toBe(
      "0.75 supply = aim for shorts; wait for 0.25 range low for longs (036 p. 2)",
    );
  });

  it("knows the new emotions and the held-past-target mistake", () => {
    for (const e of ["Euphoric", "Bored", "Wanting it back"]) expect(EMOTIONS).toContain(e);
    expect(MISTAKE_TAGS).toContain("Held past target");
  });
});

describe("reminder lines and the unlock guard", () => {
  // no DOM test setup in this repo: check the wiring in the component sources
  it("shows the two lines at the gate and in the trade", () => {
    expect(src("components/plans/mind-questions.tsx")).toContain(
      "Defend the space between candle and click",
    );
    const inTrade = src("components/plans/in-trade.tsx");
    expect(inTrade).toContain("plan.targets.length > 0");
    expect(inTrade).toContain("Euphoria disguises itself as conviction");
  });

  it("asks before it unlocks a ready plan", () => {
    const unlock = /const unlock = async[\s\S]*?\n  };/.exec(
      src("components/plans/plan-cockpit.tsx"),
    )![0];
    expect(unlock).toContain("Unlock calm plan?");
    expect(unlock.indexOf("if (!ok) return")).toBeGreaterThan(-1);
    expect(unlock.indexOf("if (!ok) return")).toBeLessThan(unlock.indexOf("ready: false"));
  });
});

describe("mentor: no price predictions", () => {
  it("spots prediction questions", () => {
    for (const q of [
      "Where will BTC go this week?",
      "Do you think NQ goes to 22000?",
      "Will ETH hit 3000?",
      "Wohin geht Gold?",
      "Where do you think BTC goes next?",
      "Wird BTC die 100k erreichen?",
    ])
      expect(isPredictionQuestion(q), q).toBe(true);
  });

  it("lets questions about the own record through", () => {
    for (const q of [
      "Where did my stops get hit?",
      "Which setup won most?",
      "Which setup had my worst win rate?",
      "Where does my process go wrong?",
      "Will my win rate reach 50 if I keep the rules?",
      "Do you think I should go through my losses?",
      "Wohin geht mein Risiko?",
    ])
      expect(isPredictionQuestion(q), q).toBe(false);
  });

  it("adds the question frame to the facts only for such a question", async () => {
    expect(MENTOR_SYSTEM).toContain("Never predict where price will go");
    expect(MENTOR_SYSTEM).toContain("is euphoria, not edge");
    const base = {
      task: "Answer.",
      knowledge: [],
      facts: "No trades.",
      cls: "crypto" as const,
      shape: { maxBullets: 3, maxWords: 90, nextPrefix: "Next:" },
      regenerate: true,
    };
    const ask = async (tag: "question" | "trader_note", text: string) => {
      prompts.length = 0;
      await runMentor({ ...base, note: { tag, text } });
      return /<facts>[\s\S]*<\/facts>/.exec(prompts[0]!)![0];
    };
    expect(await ask("question", "Where will BTC go?")).toContain("[QuestionFrame]");
    expect(await ask("question", "Which setup won most?")).not.toContain("[QuestionFrame]");
    expect(await ask("trader_note", "Where will BTC go?")).not.toContain("[QuestionFrame]");
  });
});

describe("curriculum: seven cards from 036", () => {
  it("has 144 cards, one third card in each of the seven units", () => {
    const checked = validateCurriculum(
      JSON.parse(readFileSync(join(__dirname, "../knowledge/curriculum.json"), "utf8")),
    );
    if (!checked.ok) throw new Error(checked.errors.join("\n"));
    const units = checked.curriculum.units;
    expect(units).toHaveLength(72);
    expect(units.flatMap((u) => u.cards)).toHaveLength(144);
    for (const id of ["w01-5", "w03-5", "w06-3", "w07-5", "w08-1", "w10-4", "w12-4"])
      expect(units.find((u) => u.id === id)!.cards.map((c) => c.id)).toContain(`${id}-c3`);
  });
});

describe("WB-38 and WB-39: focus and forward journal", () => {
  const ctx = { params: Promise.resolve({ resource: "learn" }) };
  const url = "http://localhost/api/workspace/learn";
  const view = async () => (await (await GET(new Request(url), ctx)).json()) as any;
  const act = (body: unknown) =>
    POST(
      new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      ctx,
    );
  const range = { economic: "", things: [], become: "" };
  const journal = {
    reasons: { personal: "time", forOthers: "family", honestSmall: "a quiet desk" },
    enoughNumber: "5000",
    enoughPurpose: "freedom",
    shortRange: {
      economic: "pay the rent",
      things: [{ id: "t1", text: "a chair", crossedOffAt: "2026-08-01" }],
      become: "patient",
    },
    longRange: range,
    lastReviewedOn: "2026-05-01",
  };
  const focus = {
    activeConcept: { title: "Ranges", startedOn: "2026-08-01", days: 14, note: "" },
    items: [
      { id: "b1", kind: "book", title: "A book", doneParts: 2, totalParts: 10, takeaway: "" },
    ],
  };

  it("starts empty", async () => {
    const v = await view();
    expect(v.focus).toEqual({ activeConcept: null, items: [] });
    expect(v.forwardJournal.reasons.personal).toBe("");
    expect(v.forwardJournal.lastReviewedOn).toBeNull();
  });

  it("saves and loads both", async () => {
    expect((await act({ action: "focus", focus })).status).toBe(200);
    expect((await act({ action: "forwardJournal", journal })).status).toBe(200);
    const v = await view();
    expect(v.focus).toEqual(focus);
    expect(v.forwardJournal).toEqual(journal);
  });

  it("rejects broken input and keeps what is stored", async () => {
    const item = focus.items[0]!;
    for (const body of [
      { action: "focus" },
      { action: "focus", focus: { ...focus, items: [{ ...item, kind: "film" }] } },
      { action: "focus", focus: { ...focus, items: [{ ...item, doneParts: 11 }] } },
      { action: "focus", focus: { activeConcept: { title: "" }, items: [] } },
      { action: "forwardJournal", journal: { ...journal, enoughNumber: "x".repeat(101) } },
      { action: "forwardJournal", journal: { ...journal, lastReviewedOn: "yesterday" } },
    ])
      expect((await act(body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
    expect((await view()).forwardJournal).toEqual(journal);
  });

  it("warns before a concept is switched inside its 14 days", () => {
    const active = focus.activeConcept;
    expect(switchNeedsConfirm(active, "2026-08-14")).toBe(true);
    expect(switchNeedsConfirm(active, "2026-08-15")).toBe(false);
    expect(switchNeedsConfirm(null, "2026-08-02")).toBe(false);
  });

  it("asks to read the goals again after more than 90 days", () => {
    expect(reviewDue("2026-05-01", "2026-07-30")).toBe(false);
    expect(reviewDue("2026-05-01", "2026-07-31")).toBe(true);
    expect(reviewDue(null, "2026-07-31")).toBe(false);
  });

  it("no AI module reads the forward journal or the size audit", () => {
    for (const file of ["server/mentor.ts", "server/ai-scope.ts", "lib/mentor-learning.ts"])
      expect(src(file), file).not.toMatch(/forwardJournal|sizeAudit/);
  });
});
