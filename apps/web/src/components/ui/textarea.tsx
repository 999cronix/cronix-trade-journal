import * as React from "react";
import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "flex min-h-[60px] w-full rounded-sm border border-[var(--border-control)] bg-[var(--surface-2)] px-3 py-2 text-body transition-colors placeholder:text-[var(--text-3)] hover:border-[var(--text-3)] focus-ring disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-[var(--danger-text)]",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
