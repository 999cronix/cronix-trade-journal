import { eq } from "drizzle-orm";
import { db, marketEvents } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, requireFound, type LooseBody } from "@/server/validation";
import { newId, nowIso } from "@/server/ids";
import { eventValues, listEvents } from "@/server/outlook";

const findEvent = (id: string) => {
  const row = db
    .select({ id: marketEvents.id })
    .from(marketEvents)
    .where(eq(marketEvents.id, id))
    .get();
  requireFound(row, "Event not found.");
};
const idParam = (request: Request) => new URL(request.url).searchParams.get("id") ?? "";

/** GET ?q=nfp -> events, newest first, matched by name. */
export const GET = handler((request: Request) => {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return ok({ events: listEvents(q) });
});

/** POST { name, date, expectation?, reaction? } -> a new event. */
export const POST = handler(async (request: Request) => {
  const b = await readJsonBody<LooseBody>(request, { optional: true });
  requireValue(b.name !== undefined && b.date !== undefined, "Enter an event name and date.");
  const id = newId();
  const now = nowIso();
  db.insert(marketEvents)
    .values({
      id,
      name: "",
      date: "",
      createdAt: now,
      updatedAt: now,
      ...eventValues(b),
    })
    .run();
  return ok({ id });
});

/** PATCH ?id= { ...changed fields } -> update an event. */
export const PATCH = handler(async (request: Request) => {
  const id = idParam(request);
  findEvent(id);
  const set = eventValues(await readJsonBody<LooseBody>(request));
  db.update(marketEvents)
    .set({ ...set, updatedAt: nowIso() })
    .where(eq(marketEvents.id, id))
    .run();
  return ok({ saved: true });
});

/** DELETE ?id= -> remove an event. */
export const DELETE = handler((request: Request) => {
  const id = idParam(request);
  findEvent(id);
  db.delete(marketEvents).where(eq(marketEvents.id, id)).run();
  return ok({ deleted: true });
});
