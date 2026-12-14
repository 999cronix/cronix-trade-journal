import { and, eq } from "drizzle-orm";
import { attachments, db, notes } from "@/db";
import { bad, handler, ok, requireValue } from "@/server/api";
import { readJsonBody, stringList, text } from "@/server/validation";
import { nowIso } from "@/server/ids";

type Params = { params: Promise<{ id: string }> };

export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const existing = db.select().from(notes).where(eq(notes.id, id)).get();
  if (!existing) return bad("Note not found", 404);
  const body = await readJsonBody(request);
  requireValue(body.title === undefined || text(body.title, 1000), "Invalid title.");
  requireValue(body.content === undefined || text(body.content, 1_000_000), "Invalid content.");
  requireValue(body.tags === undefined || stringList(body.tags), "Invalid tags.");
  requireValue(body.folderId === undefined || text(body.folderId, 200), "Invalid folder.");
  db.update(notes)
    .set({
      title: body.title ?? existing.title,
      content: body.content ?? existing.content,
      tagsJson: body.tags ? JSON.stringify(body.tags) : existing.tagsJson,
      folderId: body.folderId ?? existing.folderId,
      updatedAt: nowIso(),
    })
    .where(eq(notes.id, id))
    .run();
  return ok({ updated: true });
});

export const DELETE = handler(async (_request: Request, { params }: Params) => {
  const { id } = await params;
  if (!db.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get())
    return bad("Note not found", 404);
  db.transaction((tx) => {
    // attachments point at the note by id without a foreign key
    tx.delete(attachments)
      .where(and(eq(attachments.ownerType, "note"), eq(attachments.ownerId, id)))
      .run();
    tx.delete(notes).where(eq(notes.id, id)).run();
  });
  return ok({ deleted: true });
});
