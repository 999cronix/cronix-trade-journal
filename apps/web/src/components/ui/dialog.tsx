"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;

function DialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      {/* the overlay centres the dialog with a grid: no transform (it blurs text on half pixels)
          and no reliance on fit-content heights (some browsers stretch the dialog instead) */}
      <DialogPrimitive.Overlay className="journal-popup journal-popup-slow fixed inset-0 z-[var(--z-modal)] grid place-items-center overflow-y-auto bg-[var(--scrim)] p-3">
        <DialogPrimitive.Content
          className={cn(
            "journal-dialog relative grid w-full min-w-0 max-w-lg max-h-[calc(100dvh-24px)] gap-4 overflow-y-auto overscroll-contain rounded-lg bg-popover p-4 text-popover-foreground shadow-modal sm:p-6",
            className,
          )}
          {...props}
        >
          {children}
          <DialogPrimitive.Close className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Overlay>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col space-y-1.5", className)} {...props} />;
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("pr-6 text-title", className)} {...props} />;
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-body text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription };
