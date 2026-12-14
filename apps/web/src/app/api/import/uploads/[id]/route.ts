import { handler, ok } from "@/server/api";
import { removeUpload } from "@/server/uploads";

type Context = { params: Promise<{ id: string }> };

/** DELETE -> undo one upload: its fills are removed and the trades rebuilt. */
export const DELETE = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const upload = removeUpload(id);
  return ok({ removed: upload.inserted });
});
