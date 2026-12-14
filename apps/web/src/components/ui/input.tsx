import * as React from "react";
import { cn } from "@/lib/utils";

// Field: 32 px, --surface-2 fill, a control border that reaches 3:1 on every surface.
// Hover moves the border toward the text colour (more contrast), focus is the 2 px blue ring.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-[var(--control-h)] w-full min-w-0 rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-3 text-body transition-colors placeholder:text-[var(--text-3)] hover:border-[var(--text-3)] focus-ring disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-[var(--danger-text)]",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
