import { describe, expect, it } from "vitest";
import { parseExtraction } from "../src/lib/note-extract";

const note =
  "Setup war offensichtlich aber nicht getraut reinzugehen, dadurch Entry zu spät. Dann im GP plus FVG plus MSS entry. Hatte FOMO.";

describe("parseExtraction", () => {
  it("keeps suggestions whose quote is in the note, even inside prose or code fences", () => {
    const raw = `Here you go:\n\`\`\`json\n${JSON.stringify({
      emotion: { value: "FOMO", quote: "Hatte FOMO" },
      followedPlan: { value: false, quote: "nicht getraut reinzugehen" },
      mistakes: [{ value: "Entry zu spät", quote: "dadurch entry zu spät" }],
      tags: [
        { value: "GP", quote: "im GP plus FVG" },
        { value: "Asia sweep", quote: "sweep of the Asia low" },
      ],
    })}\n\`\`\``;
    expect(parseExtraction(raw, note)).toEqual({
      emotion: { value: "FOMO", quote: "Hatte FOMO" },
      followedPlan: { value: false, quote: "nicht getraut reinzugehen" },
      mistakes: [{ value: "Entry zu spät", quote: "dadurch entry zu spät" }],
      // the invented tag's quote is not in the note, so it is dropped
      tags: [{ value: "GP", quote: "im GP plus FVG" }],
    });
  });

  it("drops emotions outside the list and unreadable answers", () => {
    expect(
      parseExtraction(JSON.stringify({ emotion: { value: "Ecstatic", quote: "Hatte FOMO" } }), note)
        .emotion,
    ).toBeNull();
    expect(parseExtraction("sorry, I cannot", note)).toEqual({
      emotion: null,
      followedPlan: null,
      mistakes: [],
      tags: [],
    });
  });
});
