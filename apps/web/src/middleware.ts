import { NextResponse, type NextRequest } from "next/server";
import { verifyRequestOriginAndHost } from "@/lib/request-guard";

/**
 * Auth guard (only active when JOURNAL_PASSWORD is set). The session cookie is
 * validated for presence here and cryptographically in API handlers — the
 * middleware runtime has no Node crypto, so it gates navigation while the
 * handlers gate data.
 */
export const middleware = (request: NextRequest) => {
  const { pathname } = request.nextUrl;
  // The image optimizer would cache private attachments on disk; the app has no use for it.
  if (pathname.startsWith("/_next/image")) return new NextResponse(null, { status: 404 });
  // Host/Origin guard runs first, so it protects with and without a password.
  const guard = verifyRequestOriginAndHost(request);
  if (!guard.ok) return NextResponse.json({ error: guard.reason }, { status: guard.status });
  if (!process.env.JOURNAL_PASSWORD) return NextResponse.next();
  if (pathname === "/login" || pathname === "/api/auth" || pathname === "/api/health")
    return NextResponse.next();
  const cookie = request.cookies.get("journal_session")?.value;
  if (!cookie) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
};

export const config = {
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
