"use client";
import { useApi } from "@/lib/use-api";
import { useFilters } from "@/components/filter-bar";
import { MonetaryValue } from "./privacy";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtMoney, fmtNumber, fmtR, pnlClass } from "@/lib/utils";
import type { GroupSummary } from "@cronix/journal-core";
import type { mirrorSplit } from "@/lib/discipline";
interface Adherence {
  id: string;
  total: number;
  evaluated: number;
  possible: number;
  rate: number | null;
  currencies: string[];
  followed: GroupSummary;
  broken: GroupSummary;
  unassessed: number;
  rules: {
    rule: string;
    evaluated: number;
    rate: number | null;
    followed: GroupSummary;
    broken: GroupSummary;
  }[];
}
const pct = (n: number | null) => (n === null ? "-" : `${Math.round(n * 100)}%`);
export function AdherenceReport({ bookId }: { bookId: string }) {
  const { query } = useFilters();
  const { data, error } = useApi<{ books: Adherence[] }>(`/api/adherence?${query}`);
  const b = data?.books.find((b) => b.id === bookId);
  if (error)
    return (
      <p role="alert" className="text-meta text-danger-text">
        {error}
      </p>
    );
  if (!b) return null;
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex items-center justify-between">
        <span className="text-meta text-muted-foreground">Rule adherence</span>
        <strong className="text-title">{pct(b.rate)}</strong>
      </div>
      <p className="text-meta text-muted-foreground">
        {b.evaluated}/{b.possible} rule assessments across {b.total} filtered closed trades.{" "}
        {b.unassessed} trades still need assessment.
      </p>
      <div className="grid grid-cols-2 gap-3 text-meta">
        {[
          ["All rules followed", b.followed],
          ["At least one broken", b.broken],
        ].map(([title, stats]) => {
          const s = stats as GroupSummary;
          return (
            <div key={String(title)} className="rounded-md bg-muted/40 p-2">
              <p className="mb-1">{String(title)}</p>
              <p>
                {s.trades} trades · {pct(s.winRate)} win
              </p>
              {b.currencies.length <= 1 && (
                <p className={s.netPnl >= 0 ? "text-profit-text" : "text-loss-text"}>
                  <MonetaryValue>
                    {s.netPnl.toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
                    {b.currencies[0] ?? ""}
                  </MonetaryValue>
                </p>
              )}
            </div>
          );
        })}
      </div>
      {b.currencies.length > 1 && (
        <p className="text-meta text-muted-foreground">P&L hidden for mixed currencies.</p>
      )}
      <details className="text-meta">
        <summary className="cursor-pointer text-muted-foreground">Performance by rule</summary>
        <div className="mt-2 space-y-3">
          {b.rules.map((r) => (
            <div key={r.rule} className="border-t pt-2">
              <p className="">{r.rule}</p>
              <p className="text-muted-foreground">
                {pct(r.rate)} followed · {r.evaluated} assessments
              </p>
              <p>
                Followed: {r.followed.trades} trades / {pct(r.followed.winRate)} win · Broken:{" "}
                {r.broken.trades} / {pct(r.broken.winRate)} win
              </p>
              {b.currencies.length <= 1 && (
                <p>
                  Net P&L: <MonetaryValue>{r.followed.netPnl.toFixed(2)}</MonetaryValue> followed /{" "}
                  <MonetaryValue>{r.broken.netPnl.toFixed(2)}</MonetaryValue> broken{" "}
                  {b.currencies[0] ?? ""}
                </p>
              )}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

type Mirror = ReturnType<typeof mirrorSplit>;

/** B-127 / WB-28: the same sample twice, once with the plans followed, once with the plans broken. */
export function MirrorSplit({ query }: { query: string }) {
  const { data } = useApi<{ mirror: Mirror }>(`/api/discipline?${query}`);
  const m = data?.mirror;
  if (!m || m.followed.trades + m.broken.trades === 0) return null;
  const column = (title: string, side: Mirror["followed"]) => (
    <div className="space-y-1 rounded-md bg-muted/40 p-3">
      <p className="text-meta text-muted-foreground">{title}</p>
      <p>{side.trades} trades</p>
      <p>Win rate {pct(side.winRate)}</p>
      <p>Expectancy {side.expectancyR === null ? "-" : fmtR(side.expectancyR)}</p>
      <p className={pnlClass(side.netPnl)}>
        <MonetaryValue>{fmtMoney(side.netPnl)}</MonetaryValue>
        <span className="text-foreground"> · {fmtR(side.sumR)}</span>
      </p>
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-body">The mirror: followed vs broke the plan</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-body">
        <div className="grid gap-3 md:grid-cols-2">
          {column("FOLLOWED THE PLAN (Group A)", m.followed)}
          {column("BROKE THE PLAN (Group B — Where the account bled)", m.broken)}
        </div>
        <p>
          Execution gap: Following your plan across the sample would have changed your net result by{" "}
          <span className={pnlClass(m.gap.netPnl)}>
            <MonetaryValue>{fmtMoney(m.gap.netPnl)}</MonetaryValue>
          </span>{" "}
          ({fmtR(m.gap.r)}). Chase the execution number, not the profit number.
        </p>
        {m.costByMistake.length > 0 && (
          <div>
            <p className="mb-1 text-meta text-muted-foreground">Cost of broken rules by mistake</p>
            <ul className="space-y-1 text-meta">
              {m.costByMistake.map((c) => (
                <li key={c.mistake} className="flex justify-between gap-2">
                  <span>
                    {c.mistake} · {c.trades}×
                  </span>
                  <span className="font-mono tabular-nums">
                    {fmtR(c.sumR)} ·{" "}
                    <span className={pnlClass(c.netPnl)}>
                      <MonetaryValue>{fmtMoney(c.netPnl)}</MonetaryValue>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-meta text-muted-foreground">
          {fmtNumber(m.followed.trades + m.broken.trades, 0)} judged trades in the filtered sample;
          a gap on a small sample is a note, not proof.
        </p>
      </CardContent>
    </Card>
  );
}
