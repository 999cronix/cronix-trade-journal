"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

// The button is 24 x 24 (WCAG 2.5.8) and the negative margin keeps the layout footprint at the
// old 16 px; the visible 16 px box is drawn by ::before so the click target stays large.
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer group/checkbox relative -m-1 flex size-6 shrink-0 items-center justify-center rounded-sm before:absolute before:inset-1 before:rounded-xs before:border before:border-[var(--border-control)] before:bg-[var(--surface-2)] before:transition-colors hover:before:border-[var(--text-3)] focus-ring disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:text-primary-foreground data-[state=checked]:before:border-primary data-[state=checked]:before:bg-primary data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:before:border-primary data-[state=indeterminate]:before:bg-primary aria-invalid:before:border-[var(--danger-text)]",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="relative flex items-center justify-center text-current">
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className="size-3 group-data-[state=indeterminate]/checkbox:hidden"
        />
        <Minus
          aria-hidden="true"
          strokeWidth={3}
          className="hidden size-3 group-data-[state=indeterminate]/checkbox:block"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
