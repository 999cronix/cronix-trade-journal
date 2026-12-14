import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-outlook-api-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db } = await import("../src/db");
const { getOrCreateOutlook, getCustomAssets, listEvents, saveCustomAssets } =
  await import("../src/server/outlook");
const { GET: getOutlook, PUT: putOutlook } = await import("../src/app/api/outlooks/route");
const { POST: addEvent } = await import("../src/app/api/market-events/route");

afterAll(() => {
  db.$client.close();
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const post = (url: string, body: unknown) =>
  new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("getOrCreateOutlook", () => {
  it("returns the same outlook for the same asset and period", () => {
    const first = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    const again = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    expect(again.id).toBe(first.id);
  });

  it("rejects a period that does not match the horizon", () => {
    expect(() => getOrCreateOutlook("BTC", "daily", "2026-W42")).toThrow();
    expect(() => getOrCreateOutlook("BTC", "weekly", "2026-10-12")).toThrow();
  });

  it("rejects an asset that is not on the card list", () => {
    expect(() => getOrCreateOutlook("AAPL", "daily", "2026-10-12")).toThrow();
  });
});

describe("GET /api/outlooks", () => {
  it("creates the outlook for the requested period", async () => {
    const res = await getOutlook(
      new Request("http://localhost/api/outlooks?asset=ETH&horizon=weekly&period=2026-W42"),
    );
    const body = await res.json();
    expect(body.outlook).toMatchObject({ asset: "ETH", horizon: "weekly", period: "2026-W42" });
  });
});

describe("market events", () => {
  it("finds events by name, case-insensitively", async () => {
    expect(
      (
        await addEvent(
          post("http://localhost/api/market-events", { name: "NFP Sep", date: "2026-10-02" }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await addEvent(
          post("http://localhost/api/market-events", { name: "CPI", date: "2026-10-14" }),
        )
      ).status,
    ).toBe(200);
    expect(listEvents("nfp").map((e) => e.name)).toEqual(["NFP Sep"]);
  });

  it("rejects an event without a name", async () => {
    const res = await addEvent(post("http://localhost/api/market-events", { date: "2026-10-02" }));
    expect(res.status).toBe(400);
  });
});

describe("market phase and own assets", () => {
  it("saves the market phase on the outlook and returns it", async () => {
    const { id } = getOrCreateOutlook("BTC", "daily", "2026-10-12");
    const put = (body: unknown) =>
      putOutlook(
        new Request("http://x/api/outlooks", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    expect((await put({ id, marketPhase: "Range" })).status).toBe(200);
    expect((await put({ id, marketPhase: "Sideways-ish" })).status).toBe(400);
    const read = await getOutlook(
      new Request("http://x/api/outlooks?asset=BTC&horizon=daily&period=2026-10-12"),
    );
    expect((await read.json()).outlook.marketPhase).toBe("Range");
  });

  it("stores own assets and lets an outlook be opened for them", () => {
    expect(getCustomAssets()).toEqual([]);
    saveCustomAssets([{ label: "LINK", aliases: "LINKUSDT" }]);
    expect(getCustomAssets()[0]).toMatchObject({ key: "LINK", aliases: ["LINKUSDT"] });
    expect(getOrCreateOutlook("LINK", "daily", "2026-10-12").asset).toBe("LINK");
    expect(() => saveCustomAssets([{ label: "BTC", aliases: "" }])).toThrow();
  });
});
