"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { HoverHint } from "./tooltip";

// Secondary: hover and press tint the fill (--hover / --active flip with the theme),
// so interaction raises contrast instead of lowering opacity. No shadows below level 3.
const tint =
  "hover:[background-image:linear-gradient(var(--hover),var(--hover))] active:[background-image:linear-gradient(var(--active),var(--active))]";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm text-body transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary-bg)_88%,var(--primary-fg))] active:bg-[color-mix(in_srgb,var(--primary-bg)_78%,var(--primary-fg))]",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-[color-mix(in_srgb,var(--danger-bg)_88%,black)] active:bg-[color-mix(in_srgb,var(--danger-bg)_78%,black)]",
        outline:
          "border border-[var(--border-control)] bg-transparent hover:bg-accent hover:text-accent-foreground active:bg-[var(--active)]",
        secondary: `bg-secondary text-secondary-foreground ${tint}`,
        ghost: "hover:bg-accent hover:text-accent-foreground active:bg-[var(--active)]",
        link: "text-link underline-offset-4 hover:underline",
      },
      size: {
        default: "h-[var(--control-h)] px-3",
        sm: "h-[var(--control-h-sm)] px-2",
        lg: "h-[var(--control-h-lg)] px-4",
        icon: "size-[var(--control-h)]",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  title,
  children,
  onClick,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean; loading?: boolean }) {
  const Comp = asChild ? Slot : "button";
  const hint = title || (size === "icon" ? props["aria-label"] : undefined);
  const busy = loading && !asChild;
  const button = (
    <Comp
      aria-label={props["aria-label"] ?? (size === "icon" ? title : undefined)}
      // data-variant="primary" marks the one neutral, inverted call to action per view
      data-variant={!variant || variant === "default" ? "primary" : variant}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className={cn(buttonVariants({ variant, size, className }), busy && "relative")}
      onClick={
        busy ? (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault() : onClick
      }
      {...props}
    >
      {busy ? (
        <>
          {/* The label keeps its box, so the width never changes; the spinner sits on top. */}
          <Loader2
            aria-hidden="true"
            className="absolute animate-spin motion-reduce:animate-none"
          />
          <span role="status" className="sr-only">
            Loading
          </span>
          <span className="invisible inline-flex items-center gap-2">{children}</span>
        </>
      ) : (
        children
      )}
    </Comp>
  );
  return hint ? <HoverHint content={hint}>{button}</HoverHint> : button;
}

export { Button, buttonVariants };
