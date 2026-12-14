import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-pkg08-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, trades, accounts, positionRows, setSetting } = await import("../src/db").then(
  async (m) => ({ ...m, setSetting: (await import("../src/server/settings")).setSetting }),
);
const positions = await import("../src/app/api/positions/route");
const attachments = await import("../src/app/api/attachments/route");
const attachment = await import("../src/app/api/attachments/[id]/route");
const suggest = await import("../src/app/api/attachments/suggest/route");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const B = "http://127.0.0.1:3100";
const H = { host: "127.0.0.1:3100" };
const post = (body: unknown) =>
  positions.POST(
    new Request(`${B}/api/positions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...H },
      body: JSON.stringify(body),
    }),
  );
const latest = async () =>
  (await positions.GET(new Request(`${B}/api/positions`, { headers: H }))).json() as Promise<any>;

const SHEET1 = "Ticker\tShares\tLast Price\tCurrency\nAAA\t10\t70\tUSD\nBBB\t1\t30\tUSD";
const SHEET2 = "Ticker\tShares\tLast Price\tCurrency\nAAA\t5\t70\tUSD\nCCC\t1\t10\tUSD";

describe("positions API", () => {
  it("previews without writing", async () => {
    const res = await post({ mode: "preview", content: SHEET1 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.positions).toHaveLength(2);
    expect(body.positions[0].weightPct).toBeCloseTo(95.89, 1);
    expect((await latest()).snapshot).toBeNull();
  });
  it("commits a snapshot, then compares the next one with it", async () => {
    expect((await post({ mode: "commit", content: SHEET1, fileName: "a.tsv" })).status).toBe(200);
    expect((await latest()).snapshot.rows).toHaveLength(2);
    const second = await (await post({ mode: "commit", content: SHEET2 })).json();
    const view = await latest();
    expect(view.snapshot.id).toBe(second.id);
    expect(view.snapshot.rows.map((r: any) => r.symbol)).toEqual(["AAA", "CCC"]);
    expect(view.changes.map((c: any) => `${c.symbol}:${c.status}`)).toEqual([
      "AAA:changed",
      "CCC:new",
      "BBB:closed",
    ]);
    expect(view.history).toHaveLength(2);
  });
  it("rejects files without usable rows and absurd input", async () => {
    expect((await post({ mode: "commit", content: "Foo,Bar\n1,2" })).status).toBe(400);
    expect((await post({ mode: "commit", content: "" })).status).toBe(400);
    expect((await post({ mode: "nope", content: SHEET1 })).status).toBe(400);
    expect((await post({ mode: "commit", content: SHEET1, asOf: "yesterday" })).status).toBe(400);
  });
  it("deletes a snapshot together with its rows", async () => {
    const id = (await latest()).snapshot.id;
    const res = await positions.DELETE(
      new Request(`${B}/api/positions?id=${id}`, { method: "DELETE", headers: H }),
    );
    expect(res.status).toBe(200);
    expect(
      db
        .select()
        .from(positionRows)
        .all()
        .filter((r) => r.snapshotId === id),
    ).toHaveLength(0);
  });
});

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const upload = async (type: string, id: string) => {
  const form = new FormData();
  form.set("type", type);
  form.set("id", id);
  form.set("file", new Blob([png]), "BTCUSDT_2026-07-02_14-32-10.png");
  const res = await attachments.POST(
    new Request(`${B}/api/attachments`, { method: "POST", headers: H, body: form }),
  );
  return ((await res.json()) as { id: string }).id;
};
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const move = (id: string, body: unknown) =>
  attachment.PATCH(
    new Request(`${B}/api/attachments/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", ...H },
      body: JSON.stringify(body),
    }),
    idCtx(id),
  );
const list = async (type: string, id: string) =>
  (
    (await (
      await attachments.GET(
        new Request(`${B}/api/attachments?type=${type}&id=${id}`, { headers: H }),
      )
    ).json()) as any
  ).attachments;

describe("attachments: move and suggest", () => {
  db.insert(accounts)
    .values({ id: "acc", name: "a", kind: "manual", createdAt: "x" } as never)
    .run();
  db.insert(trades)
    .values({
      key: "acc:btc",
      accountId: "acc",
      symbol: "BTCUSDT",
      direction: "long",
      status: "win",
      openedAt: "2026-07-02T14:30:00.000Z",
      closedAt: "2026-07-02T15:10:00.000Z",
      quantity: 1,
      openQuantity: 0,
      avgEntry: 1,
      avgExit: 2,
      grossPnl: 1,
      fees: 0,
      netPnl: 1,
      executionCount: 2,
      executionIdsJson: "[]",
      exitsJson: "[]",
    })
    .run();

  it("moves only owner_type and owner_id (S-4)", async () => {
    const id = await upload("day", "2026-07-02");
    expect((await move(id, { type: "trade", id: "acc:btc" })).status).toBe(200);
    expect(await list("day", "2026-07-02")).toHaveLength(0);
    expect((await list("trade", "acc:btc"))[0]).toMatchObject({
      id,
      name: "BTCUSDT_2026-07-02_14-32-10.png",
    });
  });
  it("refuses unknown owners and owner types that are not move targets", async () => {
    const id = await upload("day", "2026-07-03");
    expect((await move(id, { type: "trade", id: "nope" })).status).toBe(400);
    expect((await move(id, { type: "prop-account", id: "x" })).status).toBe(400);
    expect((await move("missing", { type: "day", id: "2026-07-03" })).status).toBe(404);
  });
  it("suggests the matching trade from the file name, never writes (S-3)", async () => {
    setSetting("timeZone", "UTC");
    const url = `${B}/api/attachments/suggest?filename=${encodeURIComponent("BTCUSDT_2026-07-02_14-32-10.png")}&lastModified=0`;
    const body = (await (await suggest.GET(new Request(url, { headers: H }))).json()) as any;
    expect(body.primary).toMatchObject({ ownerType: "trade", ownerId: "acc:btc" });
    expect(body.alternatives.at(-1)).toMatchObject({ ownerType: "day", ownerId: "2026-07-02" });
  });
  it("lets the open page win and validates the page context", async () => {
    const url = `${B}/api/attachments/suggest?filename=x.png&date=2026-07-02`;
    const body = (await (await suggest.GET(new Request(url, { headers: H }))).json()) as any;
    expect(body.primary).toMatchObject({ ownerType: "day", reason: "page" });
    const badUrl = `${B}/api/attachments/suggest?filename=x.png&date=not-a-date`;
    expect((await suggest.GET(new Request(badUrl, { headers: H }))).status).toBe(400);
  });
});
