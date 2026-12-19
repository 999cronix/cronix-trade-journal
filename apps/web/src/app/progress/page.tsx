"use client";
import { Suspense, useState } from "react";
import { FilterBar } from "@/components/filter-bar";
import { ActiveConceptCard, ForwardJournalCard } from "@/components/learn/focus-and-goals";
import { DueReviews } from "@/components/learn/due-reviews";
import { ProgressList } from "@/components/learn/progress-list";
import { Routines } from "@/components/learn/routines";
import { TodayUnit } from "@/components/learn/today-unit";
import type { LearnAct, LearnView } from "@/components/learn/types";
import { WeekBlock } from "@/components/learn/week-block";
import { postJson, useApi } from "@/lib/use-api";

export default function ProgressPage() {
  return (
    <Suspense>
      <Learn />
    </Suspense>
  );
}

function Learn() {
  const { data, error, refresh } = useApi<LearnView>("/api/workspace/learn");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  const act: LearnAct = async (body) => {
    setBusy(true);
    try {
      await postJson("/api/workspace/learn", body);
      setFailure("");
      refresh();
      return true;
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <FilterBar title="Learn" />
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <p className="max-w-[65ch] text-body text-muted-foreground">
          About 10 minutes a day, plus one longer block a week. Nothing here is required and nothing
          is scored.
        </p>
        {(error || failure) && (
          <p role="alert" className="text-body text-danger-text">
            {error || failure}
          </p>
        )}
        {data && (
          <>
            <TodayUnit key={data.unit?.unit.id ?? "none"} view={data.unit} act={act} busy={busy} />
            <DueReviews due={data.due} act={act} busy={busy} />
            <WeekBlock
              view={data.weekBlock}
              blockWeekday={data.blockWeekday}
              today={data.today}
              act={act}
              busy={busy}
            />
            <ProgressList weeks={data.weeks} />
            <ActiveConceptCard focus={data.focus} today={data.today} act={act} busy={busy} />
            <ForwardJournalCard
              journal={data.forwardJournal}
              today={data.today}
              act={act}
              busy={busy}
            />
          </>
        )}
        <Routines />
      </div>
    </div>
  );
}
