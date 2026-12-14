import { describe, expect, it } from "vitest";
import { imageFilesFrom, intakeTargetAllowed, pageContextFor } from "../src/lib/screenshot-intake";

const page = { closest: () => null };
const inside = (selector: RegExp) => ({
  closest: (s: string) => (selector.test(s) ? {} : null),
});

describe("intakeTargetAllowed", () => {
  it("fires on plain page content and with nothing focused", () => {
    expect(intakeTargetAllowed(page)).toBe(true);
    expect(intakeTargetAllowed(null)).toBe(true);
  });
  it("never fires in fields, editors, dialogs or open menus", () => {
    expect(intakeTargetAllowed(inside(/textarea/))).toBe(false);
    expect(intakeTargetAllowed(inside(/contenteditable/))).toBe(false);
    expect(intakeTargetAllowed(inside(/role='dialog'/))).toBe(false);
    expect(intakeTargetAllowed(inside(/role='listbox'/))).toBe(false);
  });
  it("leaves an attachment drop zone to its own handler", () => {
    expect(intakeTargetAllowed(inside(/data-screenshot-zone/))).toBe(false);
  });
});

describe("imageFilesFrom", () => {
  const item = (kind: string, type: string, file: File | null) => ({
    kind,
    type,
    getAsFile: () => file,
  });
  const png = new File([new Uint8Array(1)], "a.png", { type: "image/png" });
  it("keeps only PNG, JPEG and WebP files; text and PDF stay untouched", () => {
    const files = imageFilesFrom([
      item("string", "text/plain", null),
      item("file", "application/pdf", new File([], "x.pdf")),
      item("file", "image/gif", new File([], "x.gif")),
      item("file", "image/png", png),
    ]);
    expect(files).toEqual([png]);
  });
});

describe("pageContextFor", () => {
  it("reads the owner from the open page", () => {
    expect(pageContextFor("/trades/acc%3Abtc", "")).toEqual({ tradeId: "acc:btc" });
    expect(pageContextFor("/journal/2026-07-02", "")).toEqual({ date: "2026-07-02" });
    expect(pageContextFor("/plans", "?plan=p1&edit=1")).toEqual({ planId: "p1" });
  });
  it("has no owner on other pages or with a broken path", () => {
    expect(pageContextFor("/", "")).toEqual({});
    expect(pageContextFor("/plans", "")).toEqual({});
    expect(pageContextFor("/trades/%E0%A4%A", "")).toEqual({});
    expect(pageContextFor("/journal/nonsense", "")).toEqual({});
  });
});
