"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { postJson } from "@/lib/use-api";
import { MentorSources } from "./mentor-sources";
import { BestExecutionCard, ReflectionCard } from "./reflection-card";
import { useRedact } from "@/lib/use-money";

/** Plan discipline → a grounded review of the last 7 days with one task for next week. */
export function WeeklyReview() {
  const redact = useRedact();
  const accounts = useSearchParams().get("accounts") ?? undefined;
  const [result, setResult] = useState<{
    review: string;
    unverified: number[];
    sources?: { id: string; title: string }[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="space-y-4">
      <ReflectionCard />
      <BestExecutionCard />
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-body">
            <Sparkles className="size-4 text-muted-foreground" /> Weekly review
          </CardTitle>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                setResult(await postJson("/api/ai/weekly", { accounts }));
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Review failed.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Thinking…" : result ? "Write again" : "Review the last 7 days"}
          </Button>
        </CardHeader>
        <CardContent className="text-body">
          {error && <p className="text-danger-text">{error}</p>}
          {result ? (
            <>
              <p className="whitespace-pre-wrap leading-relaxed">{redact(result.review)}</p>
              <p className="mt-2 text-meta text-muted-foreground">
                {result.unverified.length ? (
                  <span className="inline-flex items-center gap-1">
                    <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                    Not in your data, treat with care: {result.unverified.join(", ")}
                  </span>
                ) : (
                  "Counted by the journal; the AI only wrote it up."
                )}
              </p>
              <MentorSources sources={result.sources} />
            </>
          ) : (
            !error && (
              <p className="text-muted-foreground">
                The journal counts followed vs broken plans, repeated mistakes and state of mind;
                the AI turns it into one task for next week.
              </p>
            )
          )}
        </CardContent>
      </Card>
    </div>
  );
}
