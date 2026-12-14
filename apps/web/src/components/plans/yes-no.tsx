"use client";

import { cn } from "@/lib/utils";

/**
 * A Yes/No pair for a gate question. Yes is a plain selection (focus blue); No is a warning, not
 * a P&L colour, because a No is a stop sign and not a loss.
 */
export function YesNo({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | undefined;
  onChange: (value: boolean) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-1.5">
      {([true, false] as const).map((answer) => {
        const on = value === answer;
        return (
          <button
            key={String(answer)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(answer)}
            className={cn(
              "focus-ring h-9 min-w-14 rounded-md border px-3 text-body transition-colors hover:bg-accent",
              on &&
                (answer
                  ? "border-2 border-[var(--focus)] bg-[var(--selected-bg)] font-semibold"
                  : "border-2 border-warn-border bg-warn-bg font-semibold text-warn-text"),
            )}
          >
            {answer ? "Yes" : "No"}
          </button>
        );
      })}
    </div>
  );
}
