import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/settings", () => ({
  getAiProvider: () => "claude-code",
  getAiModel: () => "sonnet",
  getAiKey: () => null,
}));
const { runAi } = await import("../src/server/ai");

const fakeCli = (script: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "fake-claude-")), "claude");
  writeFileSync(path, `#!/bin/sh\ncat >/dev/null\n${script}\n`);
  chmodSync(path, 0o755);
  process.env.CLAUDE_BIN = path;
};
afterEach(() => delete process.env.CLAUDE_BIN);

describe("runAi through the Claude Code CLI", () => {
  it("names a used-up plan with a fixed text and its reset time", async () => {
    fakeCli(`echo "You've hit your session limit · resets 3:40pm (Europe/Berlin)"; exit 1`);
    await expect(runAi("hi")).rejects.toThrow(
      "Claude Code limit reached (resets 3:40pm (Europe/Berlin)). Try again later.",
    );
  });

  it("returns the answer", async () => {
    fakeCli(`echo "  the answer  "`);
    await expect(runAi("hi")).resolves.toBe("the answer");
  });
});
