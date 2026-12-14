import { and, eq } from "drizzle-orm";
import { db, attachments } from "@/db";
import { attachmentOwnerExists } from "@/server/attachment-owner";
import { handler, ok, requireValue } from "@/server/api";
import { readLimitedBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";
import { attachmentMime, MAX_ATTACHMENT_SIZE } from "@/lib/attachment-validation";
export const GET = handler((request: Request) => {
  const p = new URL(request.url).searchParams;
  const type = p.get("type") ?? "",
    id = p.get("id") ?? "";
  requireValue(attachmentOwnerExists(type, id), "Attachment owner not found.");
  return ok({
    attachments: db
      .select({
        id: attachments.id,
        name: attachments.name,
        mime: attachments.mime,
        size: attachments.size,
      })
      .from(attachments)
      .where(and(eq(attachments.ownerType, type), eq(attachments.ownerId, id)))
      .all(),
  });
});
export const POST = handler(async (request: Request) => {
  // Counted while streaming: a missing or false Content-Length cannot make us buffer more.
  const body = await readLimitedBody(
    request,
    MAX_ATTACHMENT_SIZE + 1_000_000,
    "Files must be 8 MB or smaller.",
  );
  const form = await new Response(body, {
    headers: { "content-type": request.headers.get("content-type") ?? "" },
  })
    .formData()
    .catch(() => null);
  requireValue(form, "Upload could not be read.");
  const type = String(form.get("type") ?? ""),
    ownerId = String(form.get("id") ?? ""),
    file = form.get("file");
  requireValue(attachmentOwnerExists(type, ownerId), "Attachment owner not found.");
  requireValue(
    file instanceof File && file.size > 0 && file.size <= MAX_ATTACHMENT_SIZE,
    "Choose a file up to 8 MB.",
  );
  const bytes = Buffer.from(await file.arrayBuffer()),
    mime = attachmentMime(bytes);
  requireValue(mime, "Supported files: PNG, JPEG, WebP and PDF.");
  const id = newId();
  db.insert(attachments)
    .values({
      id,
      ownerType: type,
      ownerId,
      name: file.name.slice(0, 200),
      mime,
      size: bytes.length,
      data: bytes,
      createdAt: nowIso(),
    })
    .run();
  return ok({ id });
});
