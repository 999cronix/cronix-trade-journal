"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { postJson } from "@/lib/use-api";
import { AiNotice } from "./ai-notice";
import { MentorSources } from "./mentor-sources";
import { useFilters } from "./filter-bar";
import { useAiRequest, type AiScope } from "@/lib/use-ai-request";
import type { AnalysisFilters } from "@cronix/journal-core";
import { useRedact } from "@/lib/use-money";

const SUGGESTIONS = [
  "What's my most expensive mistake?",
  "Which weekday should I stop trading?",
  "Am I better at longs or shorts?",
];

/** Natural-language questions against your own aggregates — BYO AI provider key. */
export function AskJournal() {
  const { values, query, timeZone } = useFilters();
  return <ScopedAskJournal key={`${timeZone}:${query}`} filters={values} timeZone={timeZone} />;
}

function ScopedAskJournal({ filters, timeZone }: { filters: AnalysisFilters; timeZone: string }) {
  const redact = useRedact();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{
    answer: string;
    scope: AiScope;
    sources?: { id: string; title: string }[];
    cachedAt?: string;
  } | null>(null);
  const { run, busy, thinking, limited, cancel, error, dismiss } = useAiRequest();
  const [lastQuestion, setLastQuestion] = useState("");

  const ask = async (q: string, regenerate = false) => {
    if (busy || !q.trim()) return;
    q = q.trim();
    setLastQuestion(q);
    setAnswer(null);
    await run(
      (signal) =>
        postJson<{
          answer: string;
          scope: AiScope;
          sources?: { id: string; title: string }[];
          cachedAt?: string;
        }>(
          regenerate ? "/api/ai/ask?regenerate=1" : "/api/ai/ask",
          { question: q, filters, timeZone },
          "POST",
          signal,
        ),
      setAnswer,
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ask your journal</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-meta text-muted-foreground">
          Uses the selected accounts and journal filters. Changing filters clears the answer.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (question.trim()) void ask(question);
          }}
        >
          <Input
            aria-label="Ask your journal a question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Why do my Monday shorts keep failing?"
          />
          <Button type="submit" disabled={busy || !question.trim()}>
            <Sparkles />
            {thinking ? "Thinking…" : "Ask"}
          </Button>
          {busy && (
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          )}
        </form>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              disabled={busy}
              className="rounded-full border px-3 py-1 text-meta text-muted-foreground hover:bg-accent disabled:cursor-wait disabled:opacity-50"
              onClick={() => {
                setQuestion(suggestion);
                void ask(suggestion);
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
        {error && (
          <AiNotice error={error} onRetry={() => void ask(lastQuestion)} onDismiss={dismiss} />
        )}
        {limited && (
          <p role="status" className="text-meta text-muted-foreground">
            The AI is resting until its limit resets. Ask again later.
          </p>
        )}
        {answer && (
          <div className="space-y-2 pt-1">
            <p className="text-meta text-muted-foreground">{answer.scope.label}</p>
            <p className="max-w-[68ch] whitespace-pre-wrap text-read">{redact(answer.answer)}</p>
            <MentorSources sources={answer.sources} />
            {answer.cachedAt && (
              <div className="flex items-center gap-2 text-meta text-muted-foreground">
                <span>Saved answer from {new Date(answer.cachedAt).toLocaleString()}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-meta"
                  disabled={busy}
                  onClick={() => void ask(lastQuestion, true)}
                >
                  Regenerate
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
