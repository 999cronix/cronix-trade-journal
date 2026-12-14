"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Ask {
  /** The question, or the message for an informational dialog. */
  title: string;
  description?: string;
  /** The button names the action ("Delete plan"), never a bare OK. Informational: "OK". */
  confirm: string;
  /** Cancel label, in the language of the screen. Defaults to "Cancel". */
  cancel?: string;
  /** Replaces alert(): only the confirm button, always resolves true. */
  info?: boolean;
}

/**
 * An in-app confirmation in place of the browser's OK/Cancel box. `ask()` resolves to true when
 * confirmed; render `dialog` once anywhere in the component.
 */
export function useConfirm() {
  const [pending, setPending] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = (options: Ask) =>
    new Promise<boolean>((resolve) => setPending({ ...options, resolve }));
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  const dialog: ReactNode = pending && (
    <Dialog open onOpenChange={(open) => !open && close(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{pending.title}</DialogTitle>
          {pending.description && <DialogDescription>{pending.description}</DialogDescription>}
        </DialogHeader>
        <div className="flex justify-end gap-2">
          {!pending.info && (
            <Button variant="outline" onClick={() => close(false)}>
              {pending.cancel ?? "Cancel"}
            </Button>
          )}
          <Button
            variant="outline"
            className={
              pending.info ? undefined : "border-loss/60 text-loss-text hover:text-loss-text"
            }
            onClick={() => close(true)}
          >
            {pending.confirm}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { ask, dialog };
}
