import { describe, expect, it } from "vitest";
import { numbersIn, ungroundedNumbers } from "../src/lib/grounding";

const facts = `Net P&L: 87.20 | avg entry 30512.2 -> exit 30566.7 | realised R 1.35 | risk 64.00
Rules: [R1] Risk 0.5% per trade, never more than 1%.`;

describe("grounding", () => {
  it("reads numbers the way people write them", () => {
    expect(numbersIn("−64.17 (−0.28%), 30,512.25 and 1.6R")).toEqual([
      -64.17, -0.28, 30512.25, 1.6,
    ]);
  });

  it("accepts figures from the facts, rounded or signed differently, and small counts", () => {
    expect(
      ungroundedNumbers(
        "You made $87.2 (1.35R) entering at 30512 after 3 attempts; rule R1 caps risk at 1%.",
        facts,
      ),
    ).toEqual([]);
  });

  it("flags invented prices and R multiples", () => {
    expect(ungroundedNumbers("A stop at 30480 would have given 2.5R.", facts)).toEqual([
      30480, 2.5,
    ]);
  });
});
