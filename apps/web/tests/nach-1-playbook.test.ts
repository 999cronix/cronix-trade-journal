import { describe, expect, it } from "vitest";
import { PLAYBOOK_TEMPLATES } from "../src/lib/playbook-templates";

describe("WB-30 model cards from Setup Models 010 (B-185 to B-188)", () => {
  const byName = (name: string) => PLAYBOOK_TEMPLATES.find((t) => t.name === name);

  it("adds the 1h long and the 1m scalp card, both long, with their source", () => {
    const h1 = byName("SS Setup, 1h long after a flush");
    const m1 = byName("SS Setup, 1m scalp");
    expect(h1?.direction).toBe("long");
    expect(m1?.direction).toBe("long");
    expect(h1?.source).toContain("B-185");
    expect(m1?.source).toContain("B-187");
  });

  it("gives the 1m scalp the entry at the FVG plus .618 and the SD 2 target", () => {
    const m1 = byName("SS Setup, 1m scalp");
    expect(m1?.entryRule).toBe("Clean retest inside the FVG + .618");
    expect(m1?.targetsRule).toContain("SD 2");
  });

  it("leaves the stop of both cards empty, because the PDF names none", () => {
    expect(byName("SS Setup, 1h long after a flush")?.stopRule).toBe("");
    expect(byName("SS Setup, 1m scalp")?.stopRule).toBe("");
  });

  it("carries the five-step fractal check line on both cards", () => {
    for (const name of ["SS Setup, 1h long after a flush", "SS Setup, 1m scalp"]) {
      const line = byName(name)?.triggers.find((t) => t.startsWith("Fractal-Prüfzeile"));
      expect(line, name).toBeDefined();
      for (const step of ["Kontext", "Tief", "Ort", "Bestätigung", "Ziel"])
        expect(line, name).toContain(step);
    }
  });
});
