import { describe, expect, it } from "vitest";
import { newsWeek, searchNewsEvents } from "../src/lib/news-weeks";

const week = (weekStart: string, events: { title: string; date: string; impact?: string }[]) =>
  newsWeek(
    events.map((e) => ({ country: "USD", impact: "High", forecast: "1%", previous: "2%", ...e })),
    weekStart,
  );

describe("searchNewsEvents", () => {
  const weeks = [
    week("2026-09-28", [
      { title: "Non-Farm Employment Change", date: "2026-10-02T08:30:00-04:00" },
      { title: "Core CPI m/m", date: "2026-09-30T08:30:00-04:00" },
    ]),
    week("2026-10-05", [
      { title: "Non-Farm Employment Change", date: "2026-10-09T08:30:00-04:00" },
    ]),
  ];
  it("finds a week type by its short name, newest first, with forecast", () => {
    const r = searchNewsEvents(weeks, "nfp");
    expect(r.map((e) => e.at.slice(0, 10))).toEqual(["2026-10-09", "2026-10-02"]);
    expect(r[0]).toMatchObject({ forecast: "1%", previous: "2%" });
  });
  it("matches other queries as a title substring and ignores blanks", () => {
    expect(searchNewsEvents(weeks, "core cpi")).toHaveLength(1);
    expect(searchNewsEvents(weeks, "  ")).toEqual([]);
  });
});
