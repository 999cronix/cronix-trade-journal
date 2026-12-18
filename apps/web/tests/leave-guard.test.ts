import { describe, expect, it } from "vitest";
import { hasUnsavedTrade, linkLeavesPage } from "@/hooks/use-leave-guard";

describe("hasUnsavedTrade", () => {
  it("is quiet without order, position or unsaved trade", () => {
    expect(hasUnsavedTrade({ order: false, position: false, lastSaved: null })).toBe(false);
    expect(hasUnsavedTrade({ order: false, position: false, lastSaved: true })).toBe(false);
  });
  it("warns for a resting order or an open position", () => {
    expect(hasUnsavedTrade({ order: true, position: false, lastSaved: null })).toBe(true);
    expect(hasUnsavedTrade({ order: false, position: true, lastSaved: null })).toBe(true);
  });
  it("warns while a closed trade is not stored yet (saving or failed)", () => {
    expect(hasUnsavedTrade({ order: false, position: false, lastSaved: false })).toBe(true);
  });
});

describe("linkLeavesPage", () => {
  const here = "https://j.test/backtest?session=a";
  const base = { href: "/plans", target: "", download: false, button: 0, mod: false };
  it("flags an internal link to another page", () => {
    expect(linkLeavesPage(base, here)).toBe(true);
    expect(linkLeavesPage({ ...base, href: "/backtest?session=b" }, here)).toBe(true);
  });
  it("ignores same page, anchors, new tabs, downloads and modified clicks", () => {
    expect(linkLeavesPage({ ...base, href: "/backtest?session=a" }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, href: "#top" }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, target: "_blank" }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, download: true }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, mod: true }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, button: 1 }, here)).toBe(false);
    expect(linkLeavesPage({ ...base, href: "mailto:a@b.c" }, here)).toBe(false);
  });
});
