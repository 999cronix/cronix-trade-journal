import { eq } from "drizzle-orm";
import { db, attachments } from "@/db";
import { handler, ok, bad, requireValue } from "@/server/api";
import { attachmentOwnerExists } from "@/server/attachment-owner";
import { oneOf, readJsonBody, text } from "@/server/validation";
type Context = { params: Promise<{ id: string }> };
export const GET = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const a = db.select().from(attachments).where(eq(attachments.id, id)).get();
  if (!a) return bad("Attachment not found", 404);
  return new Response(new Uint8Array(a.data), {
    headers: {
      "Content-Type": a.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${a.mime.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      "Cache-Control": "private, no-store",
      // Even if a viewer navigated to this URL, nothing in the file may run or load.
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});
export const DELETE = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  if (!db.select({ id: attachments.id }).from(attachments).where(eq(attachments.id, id)).get())
    return bad("Attachment not found", 404);
  db.delete(attachments).where(eq(attachments.id, id)).run();
  return ok({ deleted: true });
});

/** Where "Move to…" may put an attachment. Only the owner changes, never the file. */
const MOVE_TARGETS = ["trade", "plan", "day", "outlook"] as const;

export const PATCH = handler(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const body = await readJsonBody(request);
  requireValue(oneOf(body.type, MOVE_TARGETS) && text(body.id, 200), "Choose where to move it.");
  if (!db.select({ id: attachments.id }).from(attachments).where(eq(attachments.id, id)).get())
    return bad("Attachment not found", 404);
  requireValue(attachmentOwnerExists(body.type, body.id), "Attachment owner not found.");
  db.update(attachments)
    .set({ ownerType: body.type, ownerId: body.id })
    .where(eq(attachments.id, id))
    .run();
  return ok({ moved: true });
});
