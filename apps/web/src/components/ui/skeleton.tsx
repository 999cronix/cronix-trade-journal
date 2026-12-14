import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("journal-skeleton rounded-sm bg-[var(--skeleton)]", className)} {...props} />
  );
}

export { Skeleton };
