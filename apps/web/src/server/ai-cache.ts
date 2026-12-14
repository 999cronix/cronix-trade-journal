import { createHash } from "node:crypto";
import { db } from "@/db";

/**
 * Answers the mentor already gave, and a counter of AI runs. Both tables are created on first
 * use, so existing journals need no migration. Only the local database holds them.
 */
const MAX_AGE_DAYS = 30;
const cutoff = () => new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString();

const ensure = (() => {
  let done = false;
  return () => {
    if (done) return;
    db.$client.exec(`
      CREATE TABLE IF NOT EXISTS ai_cache (
        key TEXT PRIMARY KEY,
        response TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_usage (
        day TEXT PRIMARY KEY,
        runs INTEGER NOT NULL
      );
    `);
    // once per start: drop what is too old to be served anyway
    db.$client.prepare("DELETE FROM ai_cache WHERE created_at < ?").run(cutoff());
    done = true;
  };
})();

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Same prompt, model and knowledge base state -> same key. */
export const cacheKey = (prompt: string, model: string, kbHash: string) =>
  sha256(JSON.stringify([prompt, model, kbHash]));

/** The state of the knowledge base the prompt was built from. */
export const kbHash = (sections: { id: string; body: string }[]) =>
  sha256(sections.map((s) => `${s.id}\n${s.body}`).join("\n\n"));

export const getCached = (key: string): { response: string; createdAt: string } | null => {
  ensure();
  const row = db.$client
    .prepare("SELECT response, created_at FROM ai_cache WHERE key = ? AND created_at >= ?")
    .get(key, cutoff()) as { response: string; created_at: string } | undefined;
  return row ? { response: row.response, createdAt: row.created_at } : null;
};

export const putCached = (key: string, response: string): void => {
  ensure();
  const now = new Date();
  db.$client
    .prepare("INSERT OR REPLACE INTO ai_cache (key, response, created_at) VALUES (?, ?, ?)")
    .run(key, response, now.toISOString());
  db.$client.prepare("DELETE FROM ai_cache WHERE created_at < ?").run(cutoff());
};

const today = () => new Date().toISOString().slice(0, 10);

export const recordAiRun = (): void => {
  ensure();
  db.$client
    .prepare(
      "INSERT INTO ai_usage (day, runs) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET runs = runs + 1",
    )
    .run(today());
};

export const aiRunsToday = (): number => {
  ensure();
  const row = db.$client.prepare("SELECT runs FROM ai_usage WHERE day = ?").get(today()) as
    { runs: number } | undefined;
  return row?.runs ?? 0;
};
