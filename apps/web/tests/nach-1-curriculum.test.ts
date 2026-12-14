import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateCurriculum, type Curriculum } from "../src/lib/curriculum";

const file = join(__dirname, "..", "knowledge", "curriculum.json");
const load = () => JSON.parse(readFileSync(file, "utf8")) as Curriculum;
const unit = (c: Curriculum, id: string) => c.units.find((u) => u.id === id)!;

describe("NACH-1 Anhang F retrieval cards", () => {
  it("keeps the complete programme valid", () => {
    expect(validateCurriculum(load(), { complete: true }).ok).toBe(true);
  });

  it("adds one card (third) to each of the six micro units, with a source", () => {
    const c = load();
    for (const id of ["w01-1", "w05-1", "w08-5", "w09-2", "w09-5", "w11-3"]) {
      const cards = unit(c, id).cards;
      expect(cards.length, id).toBe(3);
      expect(cards[2]!.id, id).toBe(`${id}-c3`);
      expect(cards[2]!.source.length, id).toBeGreaterThan(0);
    }
  });

  it("leaves w03-4 at its three cards: the optional chart-colour card (L-T133) is not added", () => {
    expect(unit(load(), "w03-4").cards.map((k) => k.id)).toEqual([
      "w03-4-c1",
      "w03-4-c2",
      "w03-4-c3",
    ]);
  });

  it("adds no card to the block w01-b, because blocks hold no cards", () => {
    expect(unit(load(), "w01-b").cards).toEqual([]);
  });
});
