import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asc, inArray } from "drizzle-orm";
import { computeMetrics, matchesFilters, type AnalysisFilters } from "@cronix/journal-core";

const originalDir = process.env.JOURNAL_DATA_DIR;
const scratch = mkdtempSync(join(tmpdir(), "journal-pagination-"));
process.env.JOURNAL_DATA_DIR = scratch;
const { db, trades, accounts, settings } = await import("../src/db");
const { queryTrades, queryTradePage, rowToTrade } = await import("../src/server/trades-query");
const { GET } = await import("../src/app/api/trades/route");

const COUNT = 5000;
const SYMBOLS = ["ES", "NQ", "mes", "CL", "ÄPL"];

beforeAll(() => {
  const now = new Date().toISOString();
  db.insert(accounts)
    .values(
      ["a", "b"].map((id) => ({
        id,
        name: id,
        kind: "live" as const,
        broker: "x",
        currency: "USD",
        createdAt: now,
      })),
    )
    .run();
  db.transaction((tx) => {
    for (let i = 0; i < COUNT; i++) {
      // every 50th pair shares an open time, so the tie order is covered as well
      const slot = i % 50 === 1 ? i - 1 : i;
      const openedAt = new Date(Date.UTC(2024, 0, 1, 0, 30) + slot * 5 * 3600_000).toISOString();
      const open = i % 97 === 0;
      const closed = new Date(Date.parse(openedAt) + 600_000);
      tx.insert(trades)
        .values({
          key: `k${i}`,
          accountId: i % 2 ? "a" : "b",
          symbol: SYMBOLS[i % SYMBOLS.length]!,
          assetClass: i % 4 ? "stock" : "futures",
          direction: i % 3 ? "long" : "short",
          status: open ? "open" : "closed",
          openedAt,
          // some rows carry an offset instead of "Z"
          closedAt: open
            ? null
            : i % 31 === 0
              ? new Date(closed.getTime() + 14 * 3600_000).toISOString().replace("Z", "+14:00")
              : closed.toISOString(),
          quantity: 1 + (i % 4),
          openQuantity: open ? 1 : 0,
          avgEntry: 100,
          avgExit: open ? null : 101,
          grossPnl: (i % 11) - 5,
          fees: 0.1,
          netPnl: (i % 11) - 5,
          executionCount: 2,
          executionIdsJson: '["x","y"]',
          exitsJson: "[]",
          durationMs: open ? null : 600_000,
          notes: "n",
          tagsJson: i % 7 ? null : i % 14 ? '["a-setup","b"]' : "not json",
          playbookId: i % 13 ? null : "p1",
          reviewedAt: i % 5 ? null : now,
        })
        .run();
    }
  });
});

afterAll(() => {
  if (originalDir === undefined) delete process.env.JOURNAL_DATA_DIR;
  else process.env.JOURNAL_DATA_DIR = originalDir;
  rmSync(scratch, { recursive: true, force: true });
});

const setTimeZone = (value: string) =>
  db
    .insert(settings)
    .values({ key: "timeZone", value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();

/**
 * The previous behaviour: the account narrowing and ordering it used (its tie order depends on the
 * account index), everything else decided in JavaScript.
 */
const reference = (filters: AnalysisFilters, timeZone: string) => {
  const ids = filters.accounts
    ?.split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return db
    .select()
    .from(trades)
    .where(ids?.length ? inArray(trades.accountId, ids) : undefined)
    .orderBy(asc(trades.openedAt))
    .all()
    .map((row) => ({ row, trade: rowToTrade(row) }))
    .filter(({ trade }) => matchesFilters(trade, filters, timeZone));
};

const FILTERS: AnalysisFilters[] = [
  {},
  { accounts: "a" },
  { accounts: " a , b " },
  { accounts: "," },
  { symbol: "nq" },
  { symbol: "MES,äpl" },
  { symbol: "unknown" },
  { symbol: "," },
  { excludeSymbol: "es,ÄPL" },
  { from: "2024-03-01", to: "2024-03-31" },
  { from: "2024-03-05", to: "2024-03-05" },
  { from: "2024-06-01" },
  { to: "2024-02-01" },
  { from: "abc" },
  { to: "2024-99-99" },
  { tag: "a-setup" },
  { tag: "a-setup,b" },
  { tag: "missing" },
  { direction: "short" },
  { assetClass: "futures" },
  { playbookId: "p1" },
  { reviewed: "yes" },
  { reviewed: "no" },
  { status: "open" },
  { status: "closed" },
  { status: "win" },
  { status: "breakeven" },
  { accounts: "b", symbol: "CL", from: "2024-04-01", direction: "long", status: "loss" },
  { pnlMin: "1", weekdays: "1,2", entryAfter: "09:00" },
];
const ZONES = ["UTC", "America/New_York", "Pacific/Kiritimati", "Pacific/Pago_Pago"];

describe("SQL-narrowed trade queries match the in-memory reference", () => {
  it.each(ZONES)(
    "returns the same rows in the same order (%s)",
    (timeZone) => {
      setTimeZone(timeZone);
      for (const filters of FILTERS) {
        const want = reference(filters, timeZone);
        const got = queryTrades(filters);
        const label = JSON.stringify(filters);
        expect(got.trades, label).toEqual(want.map((p) => p.trade));
        expect(got.rows, label).toEqual(want.map((p) => ({ ...p.row, status: p.trade.status })));
      }
    },
    60_000,
  );

  it("pages the same rows, with the total, for SQL and JavaScript filters", () => {
    setTimeZone("America/New_York");
    for (const filters of FILTERS) {
      const all = queryTrades(filters).rows;
      for (const offset of [0, 100, Math.max(0, all.length - 3)]) {
        const page = queryTradePage(filters, 100, offset);
        expect(page.total, JSON.stringify(filters)).toBe(all.length);
        expect(page.rows, JSON.stringify(filters)).toEqual(all.slice(offset, offset + 100));
        expect(page.trades.map((t) => t.key)).toEqual(page.rows.map((r) => r.key));
      }
    }
  }, 60_000);
});

const get = async (query: string) => {
  const response = await GET(
    new Request(`http://127.0.0.1:3100/api/trades?${query}`, {
      headers: { host: "127.0.0.1:3100" },
    }),
  );
  return { response, body: await response.json() };
};

describe("GET /api/trades", () => {
  it("keeps the full response without a limit", async () => {
    setTimeZone("UTC");
    const { body, response } = await get("view=list&symbol=NQ");
    const want = reference({ symbol: "NQ" }, "UTC");
    expect(Object.keys(body)).toEqual(["timeZone", "trades", "metrics"]);
    expect(body.trades.map((t: { key: string }) => t.key)).toEqual(want.map((p) => p.row.key));
    expect(body.metrics).toEqual(
      JSON.parse(
        JSON.stringify(
          computeMetrics(
            want.map((p) => p.trade),
            { timeZone: "UTC" },
          ),
        ),
      ),
    );
    expect(response.headers.get("X-Total-Count")).toBe(String(want.length));
  });

  it("limits the page, caps it at 200 and keeps metrics over the whole match", async () => {
    const full = (await get("view=list&symbol=NQ")).body;
    const { body, response } = await get("view=list&symbol=NQ&limit=5000&offset=10");
    expect(body.trades).toEqual(full.trades.slice(10, 210));
    expect(body.metrics).toEqual(full.metrics);
    expect(response.headers.get("X-Total-Count")).toBe(String(full.trades.length));
  });

  it("can skip the metrics for a fast page", async () => {
    const { body, response } = await get("view=list&limit=100&metrics=0");
    expect(body.metrics).toBeUndefined();
    expect(body.trades).toHaveLength(100);
    expect(body.trades[0]).not.toHaveProperty("notes");
    expect(response.headers.get("X-Total-Count")).toBe(String(COUNT));
  });

  it.each(["limit=0", "limit=-1", "limit=abc", "limit=1.5", "limit=10&offset=-1"])(
    "rejects %s",
    async (query) => {
      expect((await get(query)).response.status).toBe(400);
    },
  );
});

describe("scale", () => {
  it("answers a filtered page of 100 out of 5,000 trades in under 25 ms", async () => {
    const times: number[] = [];
    for (let run = 0; run < 9; run++) {
      const start = performance.now();
      await get("view=list&accounts=a&symbol=NQ&limit=100&metrics=0");
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    expect(times[4]).toBeLessThan(25);
  });
});

describe("trades table", () => {
  const source = readFileSync(
    fileURLToPath(new URL("../src/app/trades/page.tsx", import.meta.url)),
    "utf8",
  );
  it("names column headers and their sort state", () => {
    expect(source).toContain('scope="col"');
    expect(source).toContain("aria-sort");
  });
  it("offers 100, 250 or all rows", () => {
    expect(source).toContain("const PAGE_SIZES = [100, 250, Infinity]");
  });
});
