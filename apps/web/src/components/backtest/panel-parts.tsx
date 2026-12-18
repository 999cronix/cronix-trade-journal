"use client";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

// small presentational pieces shared by the replay trainer's toolbar and trading panel
export function Segmented({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-0.5 rounded-lg bg-muted p-0.5", className)}>
      {children}
    </div>
  );
}
export function ToolbarButton({
  active,
  className,
  ...props
}: ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
        active && "bg-brand/15 text-brand hover:bg-brand/20 hover:text-brand",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex items-baseline justify-between text-meta text-muted-foreground">
        {label}
        {hint && <span className="font-normal opacity-80">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
export function PanelCard({ children }: { children: ReactNode }) {
  return <div className="space-y-1.5 rounded-lg border bg-background/40 p-3">{children}</div>;
}
export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-meta">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </div>
  );
}
export function Badge({ tone, children }: { tone: "profit" | "loss"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "rounded-md px-2 py-0.5 text-meta",
        tone === "profit" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss-text",
      )}
    >
      {children}
    </span>
  );
}

/** Parses a typed number (comma or point); NaN when it is not one. */
export const num = (s: string) => {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};
export const fmtPx = (v: number) => v.toFixed(2);
