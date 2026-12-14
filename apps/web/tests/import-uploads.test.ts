import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-uploads-test-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, accounts, attachments, executions, importUploads, trades } = await import("../src/db");
const { insertExecutions } = await import("../src/server/executions");
const { POST: importRoute } = await import("../src/app/api/import/route");
const { removeUpload } = await import("../src/server/uploads");

const commit = async (content: string, fileName = "orders.csv") =>
  (
    await importRoute(
      new Request("http://localhost/api/import", {
        method: "POST",
        body: JSON.stringify({
          mode: "commit",
          content,
          accountId: "tv",
          fileName,
          timeZone: "UTC",
        }),
      }),
    )
  ).json();

const HEAD = "Symbol,Seite,Typ,Menge,Ausführungspreis,Status,Schließungszeit";
const day1 = `${HEAD}
ICMARKETS:USTEC,Buy,Markt,1.6,30512.2,Ausgeführt,2026-09-22 13:31:02
ICMARKETS:USTEC,Sell,Limit,1.6,30566.7,Ausgeführt,2026-09-22 13:33:21`;
// the next export repeats day 1 and adds one trade after it
const day2 = `${day1}
ICMARKETS:XAUUSD,Buy,Markt,5,4307.13,Ausgeführt,2026-09-23 08:39:06
ICMARKETS:XAUUSD,Sell,Limit,5,4310,Ausgeführt,2026-09-23 09:00:00`;

beforeEach(() => {
  db.delete(importUploads).run();
  db.delete(trades).run();
  db.delete(executions).run();
  db.delete(attachments).run();
  db.delete(accounts).where(eq(accounts.id, "tv")).run();
  db.insert(accounts)
    .values({ id: "tv", name: "TV", kind: "import", createdAt: "2026-01-01" })
    .run();
});
afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

describe("CSV uploads", () => {
  it("tag their fills and only add what came after the watermark", async () => {
    const first = await commit(day1);
    expect(first).toMatchObject({ inserted: 2 });
    const second = await commit(day2, "orders-2.csv");
    expect(second).toMatchObject({ inserted: 2, duplicates: 2 });
    const tagged = db.select().from(executions).all();
    expect(new Set(tagged.map((e) => e.uploadId)).size).toBe(2);
    // an upload that adds nothing leaves no tag behind
    expect(await commit(day2, "again.csv")).toMatchObject({ inserted: 0 });
    expect(db.select().from(importUploads).all()).toHaveLength(2);
    // a row older than the watermark is dropped even when it is not an exact duplicate
    const late = `${HEAD}
ICMARKETS:USTEC,Buy,Markt,1,30000,Ausgeführt,2026-09-22 10:00:00`;
    expect(await commit(late, "late.csv")).toMatchObject({ inserted: 0, beforeWatermark: 1 });
  });

  it("replace a hand-entered trade with the exact fills and carry its journaling both ways", async () => {
    insertExecutions(
      "tv",
      [
        {
          symbol: "NQ",
          side: "buy",
          quantity: 1.6,
          price: 30510,
          executedAt: "2026-09-22T13:32:00.000Z",
          fee: 0,
        },
        {
          symbol: "NQ",
          side: "sell",
          quantity: 1.6,
          price: 30570,
          executedAt: "2026-09-22T13:35:00.000Z",
          fee: 0,
        },
      ],
      "manual",
    );
    const hand = db.select().from(trades).get()!;
    db.update(trades)
      .set({ notes: "Judas swing", rating: 4 })
      .where(eq(trades.key, hand.key))
      .run();
    db.insert(attachments)
      .values({
        id: "a",
        ownerType: "trade",
        ownerId: hand.key,
        name: "s.png",
        mime: "image/png",
        size: 1,
        data: Buffer.from([0]),
        createdAt: "x",
      })
      .run();

    const result = await commit(day1);
    expect(result).toMatchObject({ inserted: 2, replacedTrades: 1 });
    const exact = db.select().from(trades).all();
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({ symbol: "USTEC", notes: "Judas swing", rating: 4 });
    expect(db.select().from(attachments).get()!.ownerId).toBe(exact[0]!.key);

    removeUpload(result.uploadId);
    const back = db.select().from(trades).all();
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ key: hand.key, notes: "Judas swing", rating: 4 });
    expect(db.select().from(attachments).get()!.ownerId).toBe(hand.key);
  });
});
