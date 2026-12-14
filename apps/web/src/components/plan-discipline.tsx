"use client";

import type { GroupSummary } from "@cronix/journal-core";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonetaryValue } from "@/components/privacy";
import { useApi } from "@/lib/use-api";
import { cn, fmtMoney, fmtNumber, pnlClass } from "@/lib/utils";
import { WeeklyReview } from "./weekly-review";
import { MirrorSplit } from "./adherence-report";

interface Cell {
  trades: number;
  netPnl: number;
}
interface Discipline {
  judged: number;
  unjudged: number;
  followedRate: number | null;
  followed: GroupSummary;
  broken: GroupSummary;
  matrix: { followedWin: Cell; followedLoss: Cell; brokenWin: Cell; brokenLoss: Cell };
  emotions: (GroupSummary & { emotion: string })[];
  brokenMistakes: { mistake: string; count: number }[];
}

const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const r = (n: number | null) => (n === null ? "–" : `${fmtNumber(n, 2)}R`);

/** Reports → Plan discipline: how you executed, not how much you made. */
export function PlanDiscipline({ query }: { query: string }) {
  const { data, error } = useApi<Discipline>(`/api/discipline?${query}`);
  if (error) return <p className="text-body text-danger-text">{error}</p>;
  if (!data) return <p className="text-body text-muted-foreground">Loading report…</p>;
  if (!data.judged)
    return (
      <div className="space-y-4">
        <WeeklyReview />
        <Card>
          <CardContent className="py-12 text-center text-body text-muted-foreground">
            No trade is judged yet. Mark “Plan followed?” on a trade (or on its trade plan) and this
            report compares followed with broken plans.
          </CardContent>
        </Card>
      </div>
    );
  const m = data.matrix;
  return (
    <div className="space-y-4">
      <WeeklyReview />
      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-body">Plan followed</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-figure font-semibold tabular-nums">
              {pct(data.followedRate)}
            </div>
            <p className="text-meta text-muted-foreground">
              of {data.judged} judged trades · {data.unjudged} not judged yet
            </p>
          </CardContent>
        </Card>
        <Group title="Followed the plan" s={data.followed} tone="text-profit-text" />
        <Group title="Broke the plan" s={data.broken} tone="text-loss-text" />
      </div>

      <MirrorSplit query={query} />

      <Card>
        <CardHeader>
          <CardTitle className="text-body">Decision × result</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-body">
            <span />
            <span className="text-meta text-muted-foreground">Won</span>
            <span className="text-meta text-muted-foreground">Lost</span>
            <span className="self-center text-meta text-muted-foreground">Followed</span>
            <MatrixCell c={m.followedWin} note="Good trade. Repeat." />
            <MatrixCell c={m.followedLoss} note="Also a good trade. Nothing to fix." />
            <span className="self-center text-meta text-muted-foreground">Broke it</span>
            <MatrixCell
              c={m.brokenWin}
              note="Most dangerous: paid for the wrong thing."
              warn={m.brokenWin.trades > 0}
            />
            <MatrixCell c={m.brokenLoss} note="Bad trade, fairly punished. Study it." />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-body">State of mind</CardTitle>
          </CardHeader>
          <CardContent>
            {data.emotions.length ? (
              <table className="w-full text-body">
                <thead className="text-meta text-muted-foreground">
                  <tr>
                    <th className="text-left font-normal">Going in</th>
                    <th className="text-right font-normal">Trades</th>
                    <th className="text-right font-normal">Win</th>
                    <th className="text-right font-normal">Net P&L</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {data.emotions.map((e) => (
                    <tr key={e.emotion} className="border-t">
                      <td className="py-1 font-sans">{e.emotion}</td>
                      <td className="text-right">{e.trades}</td>
                      <td className="text-right">{pct(e.winRate)}</td>
                      <td className={cn("text-right", pnlClass(e.netPnl))}>
                        <MonetaryValue>{fmtMoney(e.netPnl)}</MonetaryValue>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-body text-muted-foreground">
                Pick a state of mind on your trades to see it here.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-body">Mistakes behind broken plans</CardTitle>
          </CardHeader>
          <CardContent>
            {data.brokenMistakes.length ? (
              <ul className="space-y-1 text-body">
                {data.brokenMistakes.map((x) => (
                  <li key={x.mistake} className="flex justify-between">
                    <span>{x.mistake}</span>
                    <span className="font-mono tabular-nums">{x.count}×</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-muted-foreground">
                Name the mistake on broken-plan trades; the most frequent one is next week’s task.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Group({ title, s, tone }: { title: string; s: GroupSummary; tone: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className={cn("text-body", tone)}>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-0.5 text-body">
        <p className="font-mono text-figure-sm font-semibold tabular-nums">
          <span className={pnlClass(s.netPnl)}>
            <MonetaryValue>{fmtMoney(s.netPnl)}</MonetaryValue>
          </span>
        </p>
        <p className="text-meta text-muted-foreground">
          {s.trades} trades · {pct(s.winRate)} win · {r(s.avgRealizedR)} avg
        </p>
      </CardContent>
    </Card>
  );
}

function MatrixCell({ c, note, warn }: { c: Cell; note: string; warn?: boolean }) {
  return (
    <div className={cn("rounded-md bg-muted/50 p-2", warn && "bg-loss/10 ring-1 ring-loss/40")}>
      <div className="font-mono font-semibold tabular-nums">
        {c.trades} ·{" "}
        <span className={pnlClass(c.netPnl)}>
          <MonetaryValue>{fmtMoney(c.netPnl)}</MonetaryValue>
        </span>
      </div>
      <div className={cn("text-meta text-muted-foreground", warn && "text-loss-text")}>{note}</div>
    </div>
  );
}
