"use client";
import { useConfirm } from "@/components/ui/use-confirm";

import { useId, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { MonetaryField } from "@/components/privacy";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OptionSelect } from "@/components/ui/option-select";
import { HoverHint } from "@/components/ui/tooltip";
import { parseDecimal, toLocalInputValue } from "@/lib/utils";
import { postJson } from "@/lib/use-api";

interface ExecutionValues {
  id: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
  source: "sync" | "import" | "manual";
}

interface Props {
  accountId: string;
  execution: ExecutionValues;
  /** The neighbouring fills of the same position, sorted. A time outside this window would be
   * misread as starting or belonging to a different position — see AddExecutionDialog. */
  notBefore?: string;
  notAfter?: string;
  /** Called with the trade key this fill now belongs to — it can differ from before the edit. */
  onSaved: (tradeKey: string | null) => void;
  /** Called after the fill is deleted, with the trade left behind (null when none is). */
  onDeleted: (tradeKey: string | null) => void;
}

export function EditExecutionDialog({
  accountId,
  execution,
  notBefore,
  notAfter,
  onSaved,
  onDeleted,
}: Props) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"buy" | "sell">(execution.side);
  const [datetime, setDatetime] = useState(toLocalInputValue(execution.executedAt));
  const [quantity, setQuantity] = useState(String(execution.quantity));
  const [price, setPrice] = useState(String(execution.price));
  const [fee, setFee] = useState(String(execution.fee));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fieldId = useId();

  const reset = () => {
    setSide(execution.side);
    setDatetime(toLocalInputValue(execution.executedAt));
    setQuantity(String(execution.quantity));
    setPrice(String(execution.price));
    setFee(String(execution.fee));
    setError("");
  };

  const inWindow =
    datetime &&
    (!notBefore || new Date(datetime) >= new Date(notBefore)) &&
    (!notAfter || new Date(datetime) <= new Date(notAfter));
  const valid = inWindow && parseDecimal(quantity) > 0 && price !== "";

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await postJson<{ tradeKey: string | null }>(
        `/api/executions/${execution.id}`,
        {
          accountId,
          side,
          quantity: parseDecimal(quantity),
          price: parseDecimal(price),
          fee: fee === "" ? 0 : parseDecimal(fee),
          executedAt: new Date(datetime).toISOString(),
        },
        "PATCH",
      );
      setOpen(false);
      onSaved(result.tradeKey);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the execution. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    if (
      !(await ask({
        title:
          "Delete this execution? The trade is recalculated without it. If it is the trade's only execution, the trade and its notes are removed.",
        confirm: "Delete",
      }))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const result = await postJson<{ tradeKey: string | null }>(
        `/api/executions/${execution.id}`,
        { accountId },
        "DELETE",
      );
      setOpen(false);
      onDeleted(result.tradeKey);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t delete the execution.");
    } finally {
      setBusy(false);
    }
  };

  if (execution.source !== "manual")
    return (
      <HoverHint content="Only manually entered fills can be edited here. Fix a synced or imported fill at its source (broker or file), then sync or import again.">
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled
          aria-label="Edit execution"
        >
          <Pencil className="h-3 w-3" />
        </Button>
      </HoverHint>
    );

  const { ask, dialog } = useConfirm();
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Edit execution">
            <Pencil className="h-3 w-3" />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit execution</DialogTitle>
            <DialogDescription>
              Correct this fill. Changing quantity, price or time rebuilds this trade and any other
              trade that fill is part of.
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-side`}>Side</Label>
                <OptionSelect
                  id={`${fieldId}-side`}
                  value={side}
                  onValueChange={(value) => setSide(value as "buy" | "sell")}
                >
                  <option value="buy">Buy</option>
                  <option value="sell">Sell</option>
                </OptionSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-datetime`}>Date & time</Label>
                <Input
                  id={`${fieldId}-datetime`}
                  type="datetime-local"
                  min={notBefore ? toLocalInputValue(notBefore) : undefined}
                  max={notAfter ? toLocalInputValue(notAfter) : undefined}
                  value={datetime}
                  onChange={(event) => setDatetime(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-quantity`}>Quantity</Label>
                <Input
                  id={`${fieldId}-quantity`}
                  placeholder="qty"
                  inputMode="decimal"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-price`}>Price</Label>
                <MonetaryField>
                  <Input
                    id={`${fieldId}-price`}
                    placeholder="price"
                    inputMode="decimal"
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                  />
                </MonetaryField>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${fieldId}-fee`}>Fee (optional)</Label>
                <MonetaryField>
                  <Input
                    id={`${fieldId}-fee`}
                    placeholder="fee"
                    inputMode="decimal"
                    value={fee}
                    onChange={(event) => setFee(event.target.value)}
                  />
                </MonetaryField>
              </div>
            </div>
            {!inWindow && datetime && (
              <p className="text-meta text-muted-foreground">
                Must stay between this position's neighbouring fills, or it would be read as a
                different position.
              </p>
            )}
            {error && (
              <p role="alert" className="text-body text-danger-text">
                {error}
              </p>
            )}
            <div className="flex justify-between gap-2">
              <Button variant="outline" size="sm" onClick={remove} disabled={busy}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
              <Button size="sm" onClick={save} disabled={!valid || busy}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </fieldset>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
