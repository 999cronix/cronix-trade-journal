"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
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
import { fmtNumber, parseDecimal, toLocalInputValue } from "@/lib/utils";
import { postJson } from "@/lib/use-api";

interface Props {
  accountId: string;
  symbol: string;
  /** The side that reduces this position — the default, since most added fills are partial exits. */
  closingSide: "buy" | "sell";
  openQuantity: number;
  /** The trade's last recorded fill (ISO). A new execution before this would be misread as
   * starting a separate position instead of adding to or closing this one. */
  notBefore: string;
  onSaved: () => void;
}

/** Adds one fill (a partial exit like TP1/TP2, an add-on, or the final close) to a trade already
 * on record. The account and symbol are fixed to this trade, so it always stitches onto it. */
export function AddExecutionDialog({
  accountId,
  symbol,
  closingSide,
  openQuantity,
  notBefore,
  onSaved,
}: Props) {
  // Defaults to now — most added fills (a TP hit, a close) happen at or near the moment you log
  // them. Clamped up to notBefore so it never opens pre-invalid.
  const defaultDatetime = () => {
    const now = new Date().toISOString();
    return toLocalInputValue(now < notBefore ? notBefore : now);
  };
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"buy" | "sell">(closingSide);
  const [datetime, setDatetime] = useState(defaultDatetime);
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fieldId = useId();

  const reset = () => {
    setSide(closingSide);
    setDatetime(defaultDatetime());
    setQuantity("");
    setPrice("");
    setFee("");
    setError("");
  };

  const valid =
    datetime &&
    parseDecimal(quantity) > 0 &&
    price !== "" &&
    new Date(datetime) >= new Date(notBefore);

  const save = async () => {
    if (busy) return;
    if (new Date(datetime) < new Date(notBefore)) {
      setError(
        "This time is before the trade's last fill. An earlier time would be read as a separate " +
          "position instead of closing this one — use a time at or after it.",
      );
      return;
    }
    if (!valid) return;
    setBusy(true);
    setError("");
    try {
      await postJson("/api/executions", {
        accountId,
        executions: [
          {
            symbol,
            side,
            quantity: parseDecimal(quantity),
            price: parseDecimal(price),
            fee: fee === "" ? 0 : parseDecimal(fee),
            executedAt: new Date(datetime).toISOString(),
          },
        ],
      });
      setOpen(false);
      reset();
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the execution. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus className="h-3.5 w-3.5" />
          Add execution
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add execution</DialogTitle>
          <DialogDescription>
            Record a partial exit (TP1, TP2…), an add-on, or the final close for {symbol}. Open
            quantity: {fmtNumber(openQuantity, 4)}.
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
                min={toLocalInputValue(notBefore)}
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
          {error && (
            <p role="alert" className="text-body text-danger-text">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <Button size="sm" onClick={save} disabled={!valid || busy}>
              {busy ? "Saving…" : "Save execution"}
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
