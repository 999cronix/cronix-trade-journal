import { db } from "@/db";
import { handler, ok } from "@/server/api";

// Never render this once at build time: the answer is about the running server.
export const dynamic = "force-dynamic";

/** Is the server up and is the journal readable? Public so the start script can ask without a login. */
export const GET = handler(
  (_request: Request) => {
    try {
      db.$client.prepare("SELECT 1").get();
      const schemaVersion = db.$client.pragma("user_version", { simple: true }) as number;
      return ok({ ok: true, db: true, schemaVersion });
    } catch {
      return ok({ ok: false, db: false }, { status: 503 });
    }
  },
  { public: true },
);
