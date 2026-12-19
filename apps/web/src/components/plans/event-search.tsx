"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NewsEvent } from "@/lib/news-weeks";
import { postJson, useApi } from "@/lib/use-api";

interface Note {
  id: string;
  name: string;
  date: string;
  expectation: string;
  reaction: string;
}

const TZ = "Europe/Berlin";
const dayKey = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const label = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TZ,
  }).format(new Date(iso));
const QUICK = ["NFP", "CPI", "FOMC", "PCE", "PPI", "GDP"];
const FIELD = "h-9 w-full rounded-md border bg-background px-2 text-body";

/** Find an event (NFP, CPI…) and see every day it happened: numbers, result, market reaction. */
export function EventSearch({ initial }: { initial: string }) {
  const [query, setQuery] = useState(initial);
  const { data, refresh } = useApi<{ releases: NewsEvent[]; notes: Note[] }>(
    query.trim() ? `/api/news-events?q=${encodeURIComponent(query)}` : null,
  );
  const releases = data?.releases ?? [];
  const noteFor = (r: NewsEvent) =>
    data?.notes.find((n) => n.date === dayKey(r.at) && n.name === r.title);
  const matched = new Set(releases.map((r) => noteFor(r)?.id));
  const loose = (data?.notes ?? []).filter((n) => !matched.has(n.id));

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          autoFocus
          type="search"
          spellCheck={false}
          aria-label="Search events"
          placeholder="Search an event, e.g. NFP"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${FIELD} h-11 pl-8 text-read`}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <Button
            key={q}
            size="sm"
            variant={query.toLowerCase() === q.toLowerCase() ? "default" : "outline"}
            aria-pressed={query.toLowerCase() === q.toLowerCase()}
            onClick={() => setQuery(q)}
          >
            {q}
          </Button>
        ))}
      </div>

      {!query.trim() && (
        <p className="text-body text-muted-foreground">
          Pick an event to see every day it was released, with forecast, result and what the market
          did. The journal collects the calendar every week, so the list grows over time.
        </p>
      )}
      {query.trim() && data && releases.length === 0 && loose.length === 0 && (
        <p className="text-body text-muted-foreground">No stored releases match “{query}”.</p>
      )}

      <ul className="space-y-2">
        {releases.map((r) => (
          <ReleaseRow key={r.at + r.title} release={r} note={noteFor(r)} onSaved={refresh} />
        ))}
      </ul>

      {loose.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-body">Your older notes</h3>
          {loose.map((n) => (
            <div key={n.id} className="rounded-lg border bg-card p-3 text-body">
              <div className="">
                {n.name} <span className="font-normal text-muted-foreground">{n.date}</span>
              </div>
              {n.expectation && <p>Result: {n.expectation}</p>}
              {n.reaction && <p className="text-muted-foreground">{n.reaction}</p>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function ReleaseRow({
  release,
  note,
  onSaved,
}: {
  release: NewsEvent;
  note: Note | undefined;
  onSaved: () => void;
}) {
  const [actual, setActual] = useState(note?.expectation ?? "");
  const [reaction, setReaction] = useState(note?.reaction ?? "");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dirty = actual !== (note?.expectation ?? "") || reaction !== (note?.reaction ?? "");

  const save = async () => {
    if (!dirty) return;
    setError("");
    setStatus("Saving…");
    try {
      if (note) {
        await postJson(
          `/api/market-events?id=${note.id}`,
          { expectation: actual, reaction },
          "PATCH",
        );
      } else if (actual.trim() || reaction.trim()) {
        await postJson("/api/market-events", {
          name: release.title,
          date: dayKey(release.at),
          expectation: actual,
          reaction,
        });
      }
      setStatus("Saved");
      onSaved();
    } catch (cause) {
      setStatus("");
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the result. Check your connection and try again.",
      );
    }
  };

  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-body font-semibold">{label(release.at)}</span>
        <span className="text-body text-muted-foreground">{release.title}</span>
        <span className="ml-auto font-mono text-meta tabular-nums text-muted-foreground">
          fc {release.forecast || "—"} · prev {release.previous || "—"}
        </span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr]">
        <label className="grid gap-1 text-meta text-muted-foreground">
          Actual
          <input
            aria-label={`Actual, ${release.title} ${label(release.at)}`}
            placeholder="e.g. 0.4%"
            value={actual}
            onChange={(e) => {
              setActual(e.target.value);
              setStatus("");
            }}
            onBlur={() => void save()}
            className={FIELD}
          />
        </label>
        <label className="grid gap-1 text-meta text-muted-foreground">
          Market reaction
          <input
            aria-label={`Market reaction, ${release.title} ${label(release.at)}`}
            placeholder="What did the market do?"
            value={reaction}
            onChange={(e) => {
              setReaction(e.target.value);
              setStatus("");
            }}
            onBlur={() => void save()}
            className={FIELD}
          />
        </label>
      </div>
      <p aria-live="polite" className="mt-1 h-4 text-right text-meta text-muted-foreground">
        {status}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-meta text-loss-text">
          {error}
        </p>
      )}
    </li>
  );
}
