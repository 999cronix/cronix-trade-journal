"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { ManualTradeEntry } from "./manual-trade-entry";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";

export function AddTradeDialog({
  onSaved,
  open: controlledOpen,
  onOpenChange,
}: {
  onSaved: () => void;
  /** Controlled mode (the global N shortcut): no trigger button is rendered. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : ownOpen;
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOwnOpen;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && (
        <DialogTrigger asChild>
          <Button size="sm" aria-keyshortcuts="N" title="Add trade (N)">
            <Plus className="h-3.5 w-3.5" />
            Add trade
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add trade</DialogTitle>
          <DialogDescription>
            Type a line like NQ long 21500 sl 21450 tp 21600 2x, or fill in the fields. Save with ⌘
            Enter. Save an entry alone for an open position, or include the exit to record a closed
            trade.
          </DialogDescription>
        </DialogHeader>
        <ManualTradeEntry
          draftKey="quick-trade-dialog"
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
