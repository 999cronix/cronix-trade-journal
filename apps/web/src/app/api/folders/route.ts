import { db, folders } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";

export const POST = handler(async (request: Request) => {
  const { name } = await readJsonBody(request);
  if (typeof name !== "string" || !name.trim()) return bad("Enter a folder name.");
  if (name.trim().length > 100) return bad("Folder names must be 100 characters or fewer.");
  const id = newId();
  db.insert(folders).values({ id, name: name.trim(), kind: "user", createdAt: nowIso() }).run();
  return ok({ id });
});
