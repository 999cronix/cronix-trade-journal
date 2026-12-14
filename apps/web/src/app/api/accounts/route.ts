import { asc, eq } from "drizzle-orm";
import { accounts, db } from "@/db";
import { bad, handler, ok, requireValue, RequestError } from "@/server/api";
import { PROFIT_METHODS, finite, oneOf, readJsonBody, text } from "@/server/validation";
import { encryptJson } from "@/server/crypto";
import { newId, nowIso } from "@/server/ids";
import { syncAccount } from "@/server/sync";
import { getDefaultAccountId } from "@/server/settings";

export const GET = handler((request: Request) => {
  if (new URL(request.url).searchParams.get("summary") === "1") {
    return ok({
      accounts: db
        .select({
          id: accounts.id,
          name: accounts.name,
          broker: accounts.broker,
          archivedAt: accounts.archivedAt,
        })
        .from(accounts)
        .orderBy(asc(accounts.createdAt))
        .all(),
      defaultAccountId: getDefaultAccountId(),
    });
  }
  const rows = db.select().from(accounts).orderBy(asc(accounts.createdAt)).all();
  return ok({
    accounts: rows.map(({ credentialsEnc, ...safe }) => ({
      ...safe,
      connected: credentialsEnc !== null,
      snapshot: safe.snapshotJson ? JSON.parse(safe.snapshotJson) : null,
    })),
    defaultAccountId: getDefaultAccountId(),
  });
});

const KINDS = ["sync", "import", "manual"] as const;

export const POST = handler(async (request: Request) => {
  const raw = await readJsonBody(request);
  requireValue(text(raw.name, 200) && raw.name.trim(), "name and kind are required");
  requireValue(oneOf(raw.kind, KINDS), "kind must be sync, import or manual");
  requireValue(raw.broker === undefined || text(raw.broker, 100), "Invalid broker.");
  requireValue(raw.currency === undefined || text(raw.currency, 10), "Invalid currency.");
  requireValue(raw.initialBalance === undefined || finite(raw.initialBalance), "Invalid balance.");
  requireValue(
    raw.profitCalcMethod === undefined || oneOf(raw.profitCalcMethod, PROFIT_METHODS),
    "profitCalcMethod must be fifo, lifo or wavg",
  );
  requireValue(
    raw.autoSync === undefined || typeof raw.autoSync === "boolean",
    "Invalid autoSync.",
  );
  const credentials = raw.credentials;
  requireValue(
    credentials === undefined ||
      (credentials !== null &&
        typeof credentials === "object" &&
        !Array.isArray(credentials) &&
        Object.values(credentials).every((v) => text(v, 4096))),
    "Invalid credentials.",
  );
  const body = {
    name: raw.name,
    kind: raw.kind,
    broker: raw.broker,
    currency: raw.currency,
    initialBalance: raw.initialBalance,
    profitCalcMethod: raw.profitCalcMethod,
    autoSync: raw.autoSync,
    credentials: credentials as Record<string, string> | undefined,
  };
  if (body.kind === "sync" && (!body.broker || !body.credentials)) {
    return bad("sync accounts need a broker and credentials");
  }

  const id = newId();
  db.insert(accounts)
    .values({
      id,
      name: body.name,
      broker: body.broker ?? "",
      kind: body.kind,
      currency: body.currency ?? "USD",
      initialBalance: body.initialBalance ?? 0,
      profitCalcMethod: body.profitCalcMethod ?? "fifo",
      credentialsEnc: body.kind === "sync" ? encryptJson(body.credentials) : null,
      autoSync: body.autoSync ?? body.kind === "sync",
      createdAt: nowIso(),
    })
    .run();

  // First sync happens right away so the account isn't born empty.
  let sync = null;
  if (body.kind === "sync") {
    try {
      sync = await syncAccount(id);
    } catch (error) {
      // Bad credentials shouldn't strand a half-created account.
      db.delete(accounts).where(eq(accounts.id, id)).run();
      return bad(error instanceof RequestError ? error.message : "Broker connection failed", 502);
    }
  }
  return ok({ id, sync });
});
