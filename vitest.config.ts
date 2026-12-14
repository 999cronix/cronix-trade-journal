import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// These suites check the content of private knowledge files that are not part of the repository.
const privateContentSuites = existsSync(local("./apps/web/knowledge/curriculum.json"))
  ? []
  : [
      "ai-hardening-and-cache",
      "curriculum",
      "learn-api",
      "market-rules",
      "market-rules-server",
      "mentor",
      "nach-1-curriculum",
    ].map((name) => `apps/web/tests/${name}.test.ts`);

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": local("./apps/web/src") } },
  test: {
    include: ["packages/*/tests/**/*.test.ts", "apps/*/tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", ...privateContentSuites],
  },
});
