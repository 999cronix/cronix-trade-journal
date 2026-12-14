import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Single-user auth, optional by design: it's your journal on your box. Set
 * JOURNAL_PASSWORD to require a login. A login mints a random 32-byte session token that
 * expires after 30 days and can be revoked (logout); only its hash is kept, in memory, bound
 * to the password it was issued for, so changing the password ends every session.
 */
export const AUTH_COOKIE = "journal_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES = 5;

type Session = { expiresAt: number; passwordFingerprint: string };
const store = globalThis as unknown as {
  __journalSessions?: Map<string, Session>;
  __journalLoginFailures?: number[];
};
const sessions = (store.__journalSessions ??= new Map());
const failures = (store.__journalLoginFailures ??= []);

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();
const fingerprint = () => sha256(process.env.JOURNAL_PASSWORD ?? "").toString("hex");

export const passwordConfigured = (): boolean => Boolean(process.env.JOURNAL_PASSWORD);

/** Both sides are hashed first, so neither length nor content shortcuts the comparison. */
export const verifyPassword = (candidate: string): boolean =>
  timingSafeEqual(sha256(process.env.JOURNAL_PASSWORD ?? ""), sha256(candidate));

export const createSession = (): string => {
  const now = Date.now();
  for (const [key, session] of sessions) if (session.expiresAt <= now) sessions.delete(key);
  const token = randomBytes(32).toString("hex");
  sessions.set(sha256(token).toString("hex"), {
    expiresAt: now + SESSION_TTL_MS,
    passwordFingerprint: fingerprint(),
  });
  return token;
};

export const revokeSession = (token: string | undefined): void => {
  if (token) sessions.delete(sha256(token).toString("hex"));
};

export const verifySession = (token: string | undefined): boolean => {
  if (!passwordConfigured()) return true;
  if (!token) return false;
  const key = sha256(token).toString("hex");
  const session = sessions.get(key);
  if (!session) return false;
  if (session.expiresAt <= Date.now() || session.passwordFingerprint !== fingerprint()) {
    sessions.delete(key);
    return false;
  }
  return true;
};

/** Seconds until the next login attempt is allowed; 0 when allowed. */
export const loginRetryAfter = (): number => {
  const now = Date.now();
  while (failures.length && now - failures[0]! >= LOGIN_WINDOW_MS) failures.shift();
  if (failures.length < LOGIN_MAX_FAILURES) return 0;
  return Math.ceil((failures[0]! + LOGIN_WINDOW_MS - now) / 1000);
};

export const recordLoginFailure = (): void => {
  failures.push(Date.now());
};

export const clearLoginFailures = (): void => {
  failures.length = 0;
};
