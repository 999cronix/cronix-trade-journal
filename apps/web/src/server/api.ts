import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyRequestOriginAndHost } from "@/lib/request-guard";
import { AUTH_COOKIE, passwordConfigured, verifySession } from "./auth";
import { logSecurityEvent, routeOf } from "./security-log";
import { RequestError } from "./validation";

export { RequestError };
export function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RequestError(message);
}

export const ok = (data: unknown, init?: ResponseInit) => {
  const headers = new Headers(init?.headers);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "private, no-store");
  return NextResponse.json(data, { ...init, headers });
};

const NO_STORE = { "Cache-Control": "private, no-store" };

export const bad = (message: string, status = 400, init?: ResponseInit) =>
  NextResponse.json(
    { error: message },
    { ...init, status, headers: { ...NO_STORE, ...init?.headers } },
  );

/** Route-handler wrapper: uniform error JSON instead of HTML 500 pages. */
export const handler =
  <A extends unknown[]>(
    fn: (...args: A) => Promise<Response> | Response,
    options: { public?: boolean } = {},
  ) =>
  async (...args: A): Promise<Response> => {
    try {
      // Second line of defence behind the middleware: same rules, enforced per route.
      const request = args.find((a): a is A[number] & Request => a instanceof Request);
      if (request) {
        const guard = verifyRequestOriginAndHost(request);
        if (!guard.ok) {
          logSecurityEvent({
            event: "request-rejected",
            route: routeOf(request),
            method: request.method,
            detail: `${guard.status} ${guard.reason}`,
          });
          return bad(guard.reason, guard.status);
        }
      }
      if (!options.public && passwordConfigured()) {
        const token = (await cookies()).get(AUTH_COOKIE)?.value;
        if (!verifySession(token)) return bad("Unauthorized", 401);
      }
      return await fn(...args);
    } catch (error) {
      if (error instanceof RequestError)
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status, headers: NO_STORE },
        );
      // Details (SQLite text, paths, parser output) stay on the server: the log keeps only the class.
      const request = args.find((a): a is A[number] & Request => a instanceof Request);
      logSecurityEvent({
        event: "server-error",
        route: request ? routeOf(request) : "?",
        method: request?.method ?? "?",
        detail: error instanceof Error ? error.name : typeof error,
      });
      return NextResponse.json(
        { error: "Internal request error.", code: "INTERNAL_ERROR" },
        { status: 500, headers: NO_STORE },
      );
    }
  };
