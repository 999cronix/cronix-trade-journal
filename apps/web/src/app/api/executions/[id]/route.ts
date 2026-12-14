import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody, type LooseBody } from "@/server/validation";
import { deleteExecution, updateExecution } from "@/server/executions";

type Params = { params: Promise<{ id: string }> };

interface UpdateBody {
  accountId?: unknown;
  side?: unknown;
  quantity?: unknown;
  price?: unknown;
  fee?: unknown;
  executedAt?: unknown;
}

/** Corrects one manually-entered fill. See `updateExecution` for why sync/import fills refuse. */
export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const body = (await readJsonBody<LooseBody>(request)) as UpdateBody;
  requireValue(typeof body?.accountId === "string" && body.accountId, "accountId is required.");
  requireValue(body.side === "buy" || body.side === "sell", "side must be buy or sell.");
  requireValue(
    typeof body.quantity === "number" && Number.isFinite(body.quantity) && body.quantity > 0,
    "quantity must be a finite positive number.",
  );
  requireValue(
    typeof body.price === "number" && Number.isFinite(body.price),
    "price must be a finite number.",
  );
  requireValue(
    body.fee === undefined || (typeof body.fee === "number" && Number.isFinite(body.fee)),
    "fee must be a finite number.",
  );
  requireValue(
    typeof body.executedAt === "string" && Number.isFinite(Date.parse(body.executedAt)),
    "executedAt is invalid.",
  );
  const tradeKey = updateExecution(body.accountId, id, {
    side: body.side,
    quantity: body.quantity,
    price: body.price,
    fee: (body.fee as number | undefined) ?? 0,
    executedAt: body.executedAt,
  });
  return ok({ saved: true, tradeKey });
});

/** Removes one manually-entered fill; the trade it belonged to is recalculated. */
export const DELETE = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const body = (await readJsonBody<LooseBody>(request)) as { accountId?: unknown };
  requireValue(typeof body?.accountId === "string" && body.accountId, "accountId is required.");
  return ok({ deleted: true, tradeKey: deleteExecution(body.accountId, id) });
});
