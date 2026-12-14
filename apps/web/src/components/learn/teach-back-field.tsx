"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TEACH_BACK_MAX, teachBackSentences } from "@/lib/learn";
import type { LearnAct } from "./types";

export function TeachBackField({
  unitId,
  saved,
  act,
  busy,
}: {
  unitId: string;
  saved: string;
  act: LearnAct;
  busy: boolean;
}) {
  const [text, setText] = useState(saved);
  const long = teachBackSentences(text) > 3;
  return (
    <div className="max-w-[65ch] space-y-2">
      <label htmlFor={`teach-${unitId}`} className="text-meta text-muted-foreground">
        Teach-back (1–3 sentences)
      </label>
      <Textarea
        id={`teach-${unitId}`}
        rows={3}
        maxLength={TEACH_BACK_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={busy || text === saved}
          onClick={() => void act({ action: "save", unitId, teachBack: text })}
        >
          Save teach-back
        </Button>
        {long && (
          <p role="status" className="text-meta text-muted-foreground">
            That is more than 3 sentences. Shorter is easier to review, but nothing is blocked.
          </p>
        )}
      </div>
    </div>
  );
}
