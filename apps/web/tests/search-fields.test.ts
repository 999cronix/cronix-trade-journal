import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** HIG search-fields: a named search input with the native clear button and no spell check. */
describe.each([
  ["app/notebook/page.tsx", "Search notes"],
  ["app/missed/page.tsx", "Search missed trades"],
  ["components/plans/plan-board.tsx", "Search plans"],
  ["components/plans/event-search.tsx", "Search events"],
  ["components/prop-firm-tracker.tsx", "Search prop records"],
  ["components/rich-editor.tsx", "Find trade by symbol, date or account"],
])("search field in %s", (path, name) => {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const at = source.indexOf(`aria-label="${name}"`);
  const tag = source.slice(source.lastIndexOf("<", at), source.indexOf("/>", at));
  it("is a named search input without spell check", () => {
    expect(at).toBeGreaterThan(0);
    expect(tag).toContain('type="search"');
    expect(tag).toContain("spellCheck={false}");
  });
});
