import { cookies } from "next/headers";
import {
  AUTH_COOKIE,
  SESSION_TTL_MS,
  clearLoginFailures,
  createSession,
  loginRetryAfter,
  passwordConfigured,
  recordLoginFailure,
  revokeSession,
  verifyPassword,
} from "@/server/auth";
import { bad, handler, ok } from "@/server/api";
import { logSecurityEvent, routeOf } from "@/server/security-log";
import { readJsonBody } from "@/server/validation";

export const POST = handler(
  async (request: Request) => {
    if (!passwordConfigured()) return ok({ authenticated: true });
    const retryAfter = loginRetryAfter();
    if (retryAfter > 0) {
      logSecurityEvent({
        event: "login-throttled",
        route: routeOf(request),
        method: request.method,
      });
      return bad("Too many attempts. Try again later.", 429, {
        headers: { "Retry-After": String(retryAfter) },
      });
    }
    const { password } = await readJsonBody(request, { maxBytes: 16_384 });
    if (typeof password !== "string" || !password || !verifyPassword(password)) {
      recordLoginFailure();
      logSecurityEvent({ event: "login-failed", route: routeOf(request), method: request.method });
      return bad("Wrong password", 401);
    }
    clearLoginFailures();
    const jar = await cookies();
    jar.set(AUTH_COOKIE, createSession(), {
      httpOnly: true,
      sameSite: "strict",
      secure: new URL(request.url).protocol === "https:",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
    return ok({ authenticated: true });
  },
  { public: true },
);

/** Logout: revokes the session on the server and clears the cookie. */
export const DELETE = handler(
  async () => {
    const jar = await cookies();
    revokeSession(jar.get(AUTH_COOKIE)?.value);
    jar.delete(AUTH_COOKIE);
    return ok({ authenticated: false });
  },
  { public: true },
);
