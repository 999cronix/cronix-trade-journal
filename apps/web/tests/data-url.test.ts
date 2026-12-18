import { describe, expect, it } from "vitest";
import { dataUrlToBlob } from "../src/lib/data-url";

describe("dataUrlToBlob", () => {
  it("decodes a base64 jpeg data URL with its type and bytes", async () => {
    const blob = dataUrlToBlob("data:image/jpeg;base64,/9j/4A==");
    expect(blob?.type).toBe("image/jpeg");
    expect([...new Uint8Array((await blob!.arrayBuffer()) ?? [])]).toEqual([
      0xff, 0xd8, 0xff, 0xe0,
    ]);
  });
  it("returns null for non-base64 or non-data URLs", () => {
    expect(dataUrlToBlob("data:text/plain,hello")).toBeNull();
    expect(dataUrlToBlob("https://example.com/a.jpg")).toBeNull();
  });
});
