import { describe, expect, it } from "vitest";
import { newsWeek, opexTypes, weekStartOf } from "../src/lib/news-weeks";

const ev = (title: string, date: string, impact = "High", country = "USD") => ({
  title,
  country,
  date,
  impact,
});

describe("newsWeek", () => {
  it("names an NFP week and keeps only USD high-impact releases and holidays", () => {
    const w = newsWeek(
      [
        ev("Non-Farm Employment Change", "2026-10-02T08:30:00-04:00"),
        ev("Unemployment Rate", "2026-10-02T08:30:00-04:00"),
        ev("ISM Services PMI", "2026-10-01T10:00:00-04:00", "Medium"),
        ev("ECB President Lagarde Speaks", "2026-09-30T09:00:00-04:00", "High", "EUR"),
      ],
      "2026-09-28",
    );
    expect(w.types).toEqual(["NFP"]);
    expect(w.events.map((e) => e.title)).toEqual([
      "Non-Farm Employment Change",
      "Unemployment Rate",
    ]);
    expect(w.events[0]?.at).toBe("2026-10-02T12:30:00.000Z");
  });

  it("stacks CPI, FOMC, a holiday and OPEX, and calls an empty week quiet", () => {
    const w = newsWeek(
      [
        ev("Core CPI m/m", "2026-03-17T08:30:00-04:00"),
        ev("FOMC Statement", "2026-03-18T14:00:00-04:00"),
        ev("Bank Holiday", "2026-03-16T00:00:00-04:00", "Holiday"),
      ],
      "2026-03-16",
    );
    expect(w.types).toEqual(["CPI", "FOMC", "Holiday", "OPEX", "Quad witching"]);
    expect(newsWeek([], "2026-09-21").types).toEqual(["Quiet"]);
  });
});

describe("week dates", () => {
  it("finds the Monday and the third-Friday expiry", () => {
    expect(weekStartOf("2026-09-26T10:00:00Z")).toBe("2026-09-21");
    expect(weekStartOf("2026-09-21")).toBe("2026-09-21");
    expect(opexTypes("2026-10-12")).toEqual(["OPEX"]); // Fri 16 Oct
    expect(opexTypes("2026-09-14")).toEqual(["OPEX", "Quad witching"]); // Fri 18 Sep
    expect(opexTypes("2026-09-21")).toEqual([]);
  });
});
