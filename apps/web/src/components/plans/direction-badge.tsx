import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** LONG / SHORT as text with an arrow, so the direction never relies on colour alone. */
export function DirectionBadge({
  direction,
  className,
}: {
  direction: "long" | "short";
  className?: string;
}) {
  const long = direction === "long";
  const Arrow = long ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-meta",
        long ? "bg-profit/15 text-profit-text" : "bg-loss/15 text-loss-text",
        className,
      )}
    >
      <Arrow className="size-3" aria-hidden />
      {long ? "LONG" : "SHORT"}
    </span>
  );
}
