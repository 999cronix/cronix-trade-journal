import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Local security log: when and where something was refused or failed, never why in the user's
 * words. Only fixed event names, the route path (no query), the method and an error class go
 * in. No bodies, notes, passwords, tokens or error messages.
 */
export type SecurityEvent = {
  event: "request-rejected" | "login-failed" | "login-throttled" | "server-error";
  route: string;
  method: string;
  /** Fixed reason code or error class name; never free text from a request. */
  detail?: string;
};

const MAX_BYTES = 1_048_576;
// Same location rule as db/index.ts dataDir(); duplicated so logging never opens the database.
const logDir = () => process.env.JOURNAL_DATA_DIR ?? join(process.cwd(), "data");
const safe = (value: string, max: number) => value.replace(/[^\x20-\x7e]/g, "?").slice(0, max);

export function logSecurityEvent(entry: SecurityEvent): void {
  try {
    const dir = logDir();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, "security.log");
    if (existsSync(file) && statSync(file).size >= MAX_BYTES) renameSync(file, `${file}.1`);
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      event: entry.event,
      route: safe(entry.route, 200),
      method: safe(entry.method, 10),
      ...(entry.detail ? { detail: safe(entry.detail, 80) } : {}),
    });
    appendFileSync(file, `${line}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
  } catch {
    // Logging must never break the request it describes.
  }
}

export const routeOf = (request: Request): string => {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "?";
  }
};
