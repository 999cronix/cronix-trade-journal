"use client";

import { FlaskConical } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { compareBacktestLive, sideStats } from "@/lib/backtest-vs-live";
import { useApi } from "@/lib/use-api";
import { cn, fmtNumber } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";

type Result = ReturnType<typeof compareBacktestLive>;
type Stats = ReturnType<typeof sideStats>;

const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const r = (n: number | null) => (n === null ? "–" : `${fmtNumber(n, 2)}R`);
const pf = (n: number | null) => (n === null ? "–" : fmtNumber(n, 2));

/** Reports → Backtest vs live: the replay edge next to the real one, in R. */
export function BacktestVsLive({ query }: { query: string }) {
  const redact = useRedact();
  const { data, error } = useApi<Result>(`/api/backtest-vs-live?${query}`);
  if (error) return <p className="text-body text-danger-text">{error}</p>;
  if (!data) return <p className="text-body text-muted-foreground">Loading report…</p>;
  const tone =
    data.verdict.kind === "holds"
      ? "border-profit/50 bg-profit/10 text-profit-text"
      : data.verdict.kind === "weaker"
        ? "border-loss/50 bg-loss/10 text-loss-text"
        : "bg-muted text-muted-foreground";
  return (
    <div className="space-y-4">
      <p className={cn("rounded-lg border px-4 py-3 text-body", tone)}>
        {redact(data.verdict.text)}
      </p>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-body">
            <FlaskConical className="size-4" /> Backtest vs live
          </CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-body">
            <thead className="text-meta text-muted-foreground">
              <tr>
                <th className="text-left font-normal" />
                <th className="text-right font-normal">Trades</th>
                <th className="text-right font-normal">Win rate</th>
                <th className="text-right font-normal">Avg R</th>
                <th className="text-right font-normal">Profit factor</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {(["all", "long", "short"] as const).map((side) => (
                <Pair
                  key={side}
                  label={side === "all" ? "All" : side === "long" ? "Long" : "Short"}
                  bt={data.backtest[side]}
                  live={data.live[side]}
                />
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-meta text-muted-foreground">
            Compared in R because backtest and live sizes differ. Live R needs a stop on the trade;{" "}
            {data.live.all.withR} of {data.live.all.trades} live trades have one. Live trades follow
            the filters above; backtest trades come from every session.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Pair({ label, bt, live }: { label: string; bt: Stats; live: Stats }) {
  const worse = (a: number | null, b: number | null) => a !== null && b !== null && b < a;
  return (
    <>
      <tr className="border-t">
        <td className="py-1 font-sans">{label}</td>
        <td colSpan={4} />
      </tr>
      <tr>
        <td className="pl-3 font-sans text-meta text-muted-foreground">Backtest</td>
        <td className="text-right">{bt.trades}</td>
        <td className="text-right">{pct(bt.winRate)}</td>
        <td className="text-right">{r(bt.avgR)}</td>
        <td className="text-right">{pf(bt.profitFactor)}</td>
      </tr>
      <tr>
        <td className="pl-3 font-sans text-meta text-muted-foreground">Live</td>
        <td className="text-right">{live.trades}</td>
        <td className={cn("text-right", worse(bt.winRate, live.winRate) && "text-loss-text")}>
          {pct(live.winRate)}
        </td>
        <td className={cn("text-right", worse(bt.avgR, live.avgR) && "text-loss-text")}>
          {r(live.avgR)}
        </td>
        <td
          className={cn(
            "text-right",
            worse(bt.profitFactor, live.profitFactor) && "text-loss-text",
          )}
        >
          {pf(live.profitFactor)}
        </td>
      </tr>
    </>
  );
}
