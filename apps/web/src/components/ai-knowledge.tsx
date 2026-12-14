"use client";

import { useEffect, useState } from "react";
import { BookMarked } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { postJson, useApi } from "@/lib/use-api";

/** Settings → the trader's own rules for the mentor, on top of the built-in knowledge base. */
export function AiKnowledge() {
  const { data } = useApi<{ knowledge: string; builtIn: { sections: number; titles: string[] } }>(
    "/api/ai/knowledge",
  );
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (data) setText(data.knowledge);
  }, [data]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BookMarked className="size-4" /> AI mentor knowledge
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-meta text-muted-foreground">
          Every AI answer (trade critique, weekly review, recap, ask) uses the built-in knowledge
          base
          {data ? ` (${data.builtIn.sections} sections)` : ""} from your Obsidian notes: Stefan B
          for psychology, context and crypto, PB Blake for NQ and gold. The journal picks the
          sections that fit each trade and names them under the answer. Write your own rules below;
          they override the knowledge base.
        </p>
        {data && (
          <details className="text-meta text-muted-foreground">
            <summary className="cursor-pointer">Show the built-in sections</summary>
            <p className="mt-1 leading-relaxed">{data.builtIn.titles.join(" · ")}</p>
          </details>
        )}
        <Textarea
          aria-label="Your own rules for the mentor"
          rows={10}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStatus("");
          }}
          placeholder="e.g. Max 2 trades per day. Gold only in NY AM. After a win the day is over…"
        />
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            disabled={!data || text === data.knowledge}
            onClick={async () => {
              try {
                await postJson("/api/ai/knowledge", { knowledge: text }, "PUT");
                setStatus("Saved");
              } catch (cause) {
                setStatus(cause instanceof Error ? cause.message : "Could not save.");
              }
            }}
          >
            Save my rules
          </Button>
          <span className="text-meta text-muted-foreground">
            {status || `${text.length.toLocaleString()} / 30,000 characters`}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
