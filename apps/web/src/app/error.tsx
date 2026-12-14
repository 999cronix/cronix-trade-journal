"use client";

import Link from "next/link";
import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";

/** Route-level failure: say what happened, offer a retry and a way back (no dead end). */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 p-6 pt-16">
      <h1 className="text-title">Something went wrong</h1>
      <p className="text-body text-muted-foreground">
        This page could not be shown. Your data is untouched. Try again, or go back to the
        dashboard.
      </p>
      {error.message && (
        <p className="text-meta break-words text-[var(--text-3)]">
          {error.message}
          {error.digest ? ` (${error.digest})` : ""}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={reset} className={buttonVariants()}>
          Try again
        </button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
