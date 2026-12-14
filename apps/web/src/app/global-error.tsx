"use client";

import "./globals.css";
import { buttonVariants } from "@/components/ui/button";

/** Last resort when the root layout itself fails: it replaces <html>, so it brings its own. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen font-sans">
        <main className="mx-auto flex max-w-md flex-col gap-4 p-6 pt-16">
          <h1 className="text-title">The journal could not start</h1>
          <p className="text-body text-muted-foreground">
            The app failed while loading. Your data is untouched. Try again; if it keeps failing,
            restart the journal.
          </p>
          {error.digest && (
            <p className="text-meta text-[var(--text-3)]">Reference: {error.digest}</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={reset} className={buttonVariants()}>
              Try again
            </button>
            {/* a plain link: the router may be the thing that failed */}
            <a href="/" className={buttonVariants({ variant: "outline" })}>
              Back to Dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
