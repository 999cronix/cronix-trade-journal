"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ANSWER_MAX } from "@/lib/learn";
import type { DueCard, LearnAct } from "./types";

const RATINGS = [
  ["knew", "Knew it"],
  ["partly", "Partly"],
  ["no", "No"],
] as const;

function ReviewCard({ card, act, busy }: { card: DueCard; act: LearnAct; busy: boolean }) {
  // The typed answer stays in this component; only the rating is saved.
  const [mine, setMine] = useState("");
  const [shown, setShown] = useState(false);
  const inputId = `answer-${card.id}`;
  return (
    <li className="space-y-3 border-t border-border py-4 first:border-t-0 first:pt-0">
      <p className="text-meta text-muted-foreground">{card.unitTitle}</p>
      <p className="max-w-[65ch] text-read">{card.q}</p>
      <div className="max-w-[65ch] space-y-1">
        <label htmlFor={inputId} className="text-meta text-muted-foreground">
          Your answer
        </label>
        <Textarea
          id={inputId}
          rows={2}
          maxLength={ANSWER_MAX}
          value={mine}
          onChange={(e) => setMine(e.target.value)}
        />
      </div>
      {shown ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="max-w-[65ch] text-body">{card.a}</p>
            <p className="text-meta text-muted-foreground">{card.source}</p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="How did it go?">
            {RATINGS.map(([answer, label]) => (
              <Button
                key={answer}
                variant="outline"
                disabled={busy}
                onClick={() => void act({ action: "rate", cardId: card.id, answer })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <Button variant="outline" onClick={() => setShown(true)}>
          Show answer
        </Button>
      )}
    </li>
  );
}

export function DueReviews({
  due,
  act,
  busy,
}: {
  due: { cards: DueCard[]; waiting: number };
  act: LearnAct;
  busy: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Due reviews</CardTitle>
      </CardHeader>
      <CardContent>
        {due.cards.length === 0 ? (
          <p className="text-body text-muted-foreground">No reviews due.</p>
        ) : (
          <ul>
            {due.cards.map((c) => (
              <ReviewCard key={c.id} card={c} act={act} busy={busy} />
            ))}
          </ul>
        )}
        {due.waiting > 0 && (
          <p className="mt-3 text-meta text-muted-foreground">{due.waiting} more waiting</p>
        )}
      </CardContent>
    </Card>
  );
}
