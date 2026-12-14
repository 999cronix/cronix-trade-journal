import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-learn-api-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, learnProgress } = await import("../src/db");
const { GET, POST } = await import("../src/app/api/workspace/[resource]/route");
const { eq } = await import("drizzle-orm");

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const at = (iso: string) => vi.setSystemTime(new Date(`${iso}T09:00:00Z`));
const ctx = { params: Promise.resolve({ resource: "learn" }) };
const view = async () => {
  const res = await GET(new Request("http://localhost/api/workspace/learn"), ctx);
  expect(res.status).toBe(200);
  return (await res.json()) as any;
};
const act = (body: unknown) =>
  POST(
    new Request("http://localhost/api/workspace/learn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    ctx,
  );
const row = (id: string) => db.select().from(learnProgress).where(eq(learnProgress.id, id)).get();

describe("GET learn", () => {
  it("starts with the first unit, nothing due, no rows", async () => {
    at("2026-11-16");
    const v = await view();
    expect(v.today).toBe("2026-11-16");
    expect(v.unit.unit.id).toBe("w01-1");
    expect(v.unit.unit.cards).toHaveLength(3);
    expect(v.due).toEqual({ cards: [], waiting: 0 });
    expect(v.blockWeekday).toBe(6);
    expect(v.weeks[0].label).toBe("0 of 6 done · 0 understood");
    expect(db.select().from(learnProgress).all()).toHaveLength(0);
  });
});

describe("POST learn: done, rate, save", () => {
  it("marking a unit done creates its cards, due tomorrow, and moves on", async () => {
    at("2026-11-16");
    expect((await act({ action: "done", unitId: "w01-2" })).status).toBe(200);
    expect(row("unit:w01-2")).toMatchObject({ status: "done", doneAt: "2026-11-16" });
    expect(row("card:w01-2-c1")).toMatchObject({
      status: "scheduled",
      stage: 0,
      anchorDate: "2026-11-16",
      dueDate: "2026-11-17",
    });
    expect(row("card:w01-2-c2")?.dueDate).toBe("2026-11-17");
    const v = await view();
    expect(v.unit.unit.id).toBe("w01-1");
    expect(v.due.cards).toEqual([]);
  });

  it("refuses to mark the same unit done twice and unknown units", async () => {
    at("2026-11-16");
    expect((await act({ action: "done", unitId: "w01-2" })).status).toBe(400);
    expect((await act({ action: "done", unitId: "nope" })).status).toBe(400);
  });

  it("shows the cards on the due day and follows the worked example", async () => {
    at("2026-11-17");
    let v = await view();
    expect(v.due.cards.map((c: any) => c.id)).toEqual(["w01-2-c1", "w01-2-c2"]);
    expect(v.due.cards[0]).toMatchObject({ unitTitle: "Size from risk and stop" });
    await act({ action: "rate", cardId: "w01-2-c1", answer: "knew" });
    expect(row("card:w01-2-c1")).toMatchObject({ stage: 1, dueDate: "2026-11-19", goodStreak: 1 });
    v = await view();
    expect(v.due.cards.map((c: any) => c.id)).toEqual(["w01-2-c2"]);

    at("2026-11-19");
    await act({ action: "rate", cardId: "w01-2-c1", answer: "no" });
    expect(row("card:w01-2-c1")).toMatchObject({
      stage: 0,
      anchorDate: "2026-11-19",
      dueDate: "2026-11-20",
      lastAnswer: "no",
    });
  });

  it("does not store the written answer, only the rating, and rejects a card that is not due", async () => {
    at("2026-11-19");
    const res = await act({
      action: "rate",
      cardId: "w01-2-c1",
      answer: "knew",
      yourAnswer: "secret",
    });
    expect(res.status).toBe(400); // due only on the 20th
    at("2026-11-20");
    expect(
      (await act({ action: "rate", cardId: "w01-2-c1", answer: "knew", yourAnswer: "secret" }))
        .status,
    ).toBe(200);
    const stored = JSON.stringify(db.select().from(learnProgress).all());
    expect(stored).not.toContain("secret");
    expect((await act({ action: "rate", cardId: "w01-2-c1", answer: "maybe" })).status).toBe(400);
    expect((await act({ action: "rate", cardId: "unknown", answer: "knew" })).status).toBe(400);
  });

  it("skip leaves no cards and the unit is not offered again", async () => {
    at("2026-11-20");
    expect((await act({ action: "skip", unitId: "w01-1" })).status).toBe(200);
    expect(row("unit:w01-1")?.status).toBe("skipped");
    expect(row("card:w01-1-c1")).toBeUndefined();
    const v = await view();
    expect(v.unit.unit.id).toBe("w01-3");
  });

  it("saves teach-back and replay count of the block, with checks", async () => {
    at("2026-11-21");
    expect(
      (await act({ action: "save", unitId: "w01-b", teachBack: "x".repeat(601) })).status,
    ).toBe(400);
    expect(
      (await act({ action: "save", unitId: "w01-b", replayHits: 4, replayTotal: 3 })).status,
    ).toBe(400);
    expect(
      (await act({ action: "save", unitId: "w01-b", replayHits: 1.5, replayTotal: 3 })).status,
    ).toBe(400);
    expect((await act({ action: "save", unitId: "w01-b", exercises: { "9": true } })).status).toBe(
      400,
    );
    expect(
      (
        await act({
          action: "save",
          unitId: "w01-b",
          teachBack: "Size is risk divided by stop; leverage only changes margin.",
          replayHits: 3,
          replayTotal: 3,
          exercises: { "1": true },
        })
      ).status,
    ).toBe(200);
    expect(row("unit:w01-b")).toMatchObject({
      status: "open",
      replayHits: 3,
      replayTotal: 3,
      exerciseJson: '{"1":true}',
    });
    const v = await view();
    expect(v.unit.unit.id).toBe("w01-b"); // Saturday is the block day
    expect(v.unit.state.teachBack).toContain("risk divided by stop");
  });

  it("two knew-it ratings 3+ days apart make a micro unit understood", async () => {
    at("2026-11-24");
    await act({ action: "done", unitId: "w01-3" });
    at("2026-11-25");
    await act({ action: "rate", cardId: "w01-3-c1", answer: "knew" });
    await act({ action: "rate", cardId: "w01-3-c2", answer: "knew" });
    at("2026-11-28");
    await act({ action: "rate", cardId: "w01-3-c1", answer: "knew" });
    expect(row("unit:w01-3")?.status).toBe("done");
    await act({ action: "rate", cardId: "w01-3-c2", answer: "knew" });
    expect(row("card:w01-3-c1")?.status).toBe("understood");
    expect(row("unit:w01-3")?.status).toBe("understood");
    const v = await view();
    expect(v.weeks[0].understood).toBe(1);
  });
});

describe("POST learn: negative replay counts", () => {
  it("rejects a negative hits or total on its own", async () => {
    at("2026-11-21");
    expect((await act({ action: "save", unitId: "w01-5", replayHits: -1 })).status).toBe(400);
    expect((await act({ action: "save", unitId: "w01-5", replayTotal: -2 })).status).toBe(400);
    expect((await act({ action: "save", unitId: "w01-5", replayHits: 1.5 })).status).toBe(400);
  });
});

describe("learn follows the journal time zone", () => {
  it("uses the Berlin date after midnight Berlin time while UTC is still the day before", async () => {
    const { setSetting } = await import("../src/server/settings");
    setSetting("timeZone", "Europe/Berlin");
    vi.setSystemTime(new Date("2026-12-01T23:30:00Z")); // 2026-12-02 00:30 in Berlin
    expect((await view()).today).toBe("2026-12-02");
    expect((await act({ action: "done", unitId: "w01-4" })).status).toBe(200);
    expect(row("unit:w01-4")?.doneAt).toBe("2026-12-02");
    expect(row("card:w01-4-c1")?.dueDate).toBe("2026-12-03");
    vi.setSystemTime(new Date("2026-12-02T22:30:00Z")); // 2026-12-02 23:30 Berlin
    vi.setSystemTime(new Date("2026-12-02T22:30:00Z")); // 2026-12-02 23:30 Berlin
    expect((await view()).today).toBe("2026-12-02");
    vi.setSystemTime(new Date("2026-12-02T23:30:00Z")); // 2026-12-03 00:30 Berlin
    const v = await view();
    expect(v.today).toBe("2026-12-03");
    expect(v.due.cards.some((c: any) => c.id === "w01-4-c1")).toBe(true); // due on the 3rd, Berlin date
    setSetting("timeZone", "UTC");
  });
});

describe("POST learn: block day, validation, unknown rows", () => {
  it("saves the block weekday and rejects other values", async () => {
    at("2026-11-28");
    expect((await act({ action: "blockDay", day: 0 })).status).toBe(200);
    expect((await view()).blockWeekday).toBe(0);
    expect((await act({ action: "blockDay", day: 7 })).status).toBe(400);
    expect((await act({ action: "blockDay", day: "x" })).status).toBe(400);
    expect((await act({ action: "nothing" })).status).toBe(400);
  });

  it("ignores rows of units that are not in the file and never deletes them", async () => {
    at("2026-11-28");
    db.insert(learnProgress)
      .values({
        id: "card:w99-1-c1",
        kind: "card",
        itemId: "w99-1-c1",
        status: "scheduled",
        dueDate: "2026-11-01",
        updatedAt: "2026-11-01",
      })
      .run();
    const v = await view();
    expect(v.due.cards.map((c: any) => c.id)).not.toContain("w99-1-c1");
    expect(row("card:w99-1-c1")).toBeDefined();
  });

  it("does not touch the progress resource", async () => {
    const res = await GET(new Request("http://localhost/api/workspace/progress"), {
      params: Promise.resolve({ resource: "progress" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveProperty("rules");
  });
});
