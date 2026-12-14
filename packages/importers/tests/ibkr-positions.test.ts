import { describe, expect, it } from "vitest";
import { parseAuto } from "../src/detect";
import { parsePositions } from "../src/positions";

const STATEMENT = `Statement,Header,Field Name,Field Value
Statement,Data,Period,"July 1, 2026 - July 2, 2026"
Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code
Trades,Data,Order,Stocks,USD,AAPL,"2026-07-01, 09:31:00",100,185.50,187.0,-18550,-1.00,18551,0,150,O
Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price,Cost Basis,Close Price,Value,Unrealized P/L,Code
Open Positions,Data,Summary,Stocks,USD,AAPL,100,1,185.5,18550,190,19000,450,
Open Positions,Data,Summary,Stocks,EUR,"SAP",-20,1,"1,200.5",-24010,1180,-23600,410,
Open Positions,Data,Summary,Futures,USD,NQZ6,2,20,20100.25,803610,20250.5,810020,6410,
Open Positions,Data,Summary,Stocks,USD,=HYPERLINK("http://x"),5,1,1,5,1,5,0,
Open Positions,Total,,Stocks,USD,,,,,18550,,19000,450,
`;

describe("IBKR Open Positions section", () => {
  it("reads every Summary row and skips totals and formula-like symbols", () => {
    const result = parsePositions(STATEMENT);
    expect(result.source).toBe("ibkr");
    expect(result.positions.map((p) => p.symbol)).toEqual(["AAPL", "SAP", "NQZ6"]);
    expect(result.skippedRows).toBe(1);
    const [aapl, sap, nq] = result.positions;
    expect(aapl).toMatchObject({
      side: "long",
      quantity: 100,
      avgCost: 185.5,
      markPrice: 190,
      marketValue: 19000,
      unrealizedPnl: 450,
      currency: "USD",
      assetClass: "equity",
    });
    expect(sap).toMatchObject({ side: "short", quantity: 20, avgCost: 1200.5, currency: "EUR" });
    expect(nq).toMatchObject({ assetClass: "futures", marketValue: 810020 });
  });

  it("does not change how the same statement imports as trades", () => {
    expect(parseAuto(STATEMENT)?.executions).toHaveLength(1);
  });
});

describe("generic positions table", () => {
  it("maps a pasted Google Sheets TSV by column names", () => {
    const tsv =
      "Ticker\tShares\tAvg Cost\tLast Price\tCurrency\nBTCUSDT\t0.5\t60000\t65000\tUSD\nSAP\t10\t150,5\t160\tEUR";
    const result = parsePositions(tsv);
    expect(result.source).toBe("table");
    expect(result.positions).toHaveLength(2);
    expect(result.positions[0]).toMatchObject({
      symbol: "BTCUSDT",
      quantity: 0.5,
      avgCost: 60000,
      markPrice: 65000,
      marketValue: 32500,
      unrealizedPnl: 2500,
    });
    expect(result.positions[1]).toMatchObject({ avgCost: 150.5, currency: "EUR" });
  });

  it("reports an error when no symbol or quantity column exists", () => {
    const result = parsePositions("Foo,Bar\n1,2");
    expect(result.positions).toEqual([]);
    expect(result.errors?.[0]).toMatch(/symbol and quantity/i);
  });
});

describe("no broker connection", () => {
  it("the importer sources contain no network client", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["positions.ts", "position-types.ts", "formats/ibkr.ts"]) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      expect(source, file).not.toMatch(
        /\bfetch\(|XMLHttpRequest|WebSocket|node:(net|http|https|tls|dgram)|from "(net|http|https)"|:7496|:7497|:5000/,
      );
    }
  });
});
