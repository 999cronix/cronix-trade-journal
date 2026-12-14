"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useApi } from "@/lib/use-api";
import { useRulebook } from "@/lib/use-rulebook";
import { fmtNumber } from "@/lib/utils";
import { isTracking, seriesInputs, simulateSpread } from "@/lib/series-spread";

type Inputs = ReturnType<typeof seriesInputs>;
const W = 600;
const H = 200;

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${fmtNumber(Math.abs(n), 1)}%`;

/** WB-28: 15 equity curves of the same edge. Spread is chance; this is no forecast. */
export function SeriesSpread({ query }: { query: string }) {
  const { data } = useApi<{ series: Inputs }>(`/api/discipline?${query}`);
  const rulebook = useRulebook();
  const [win, setWin] = useState("44");
  const [avgWin, setAvgWin] = useState("2");
  const [avgLoss, setAvgLoss] = useState("1");
  const [risk, setRisk] = useState("0.5");
  const [count, setCount] = useState(100);
  const own = data?.series;
  useEffect(() => {
    if (!own) return;
    if (own.winRate !== null) setWin(String(Math.round(own.winRate * 100)));
    if (own.avgWinR !== null) setAvgWin(String(Math.round(own.avgWinR * 100) / 100));
    if (own.avgLossR !== null) setAvgLoss(String(Math.round(own.avgLossR * 100) / 100));
  }, [own]);
  const risk0 = rulebook.data?.rulebook?.maxRiskPct;
  useEffect(() => {
    if (risk0 !== undefined) setRisk(String(risk0));
  }, [risk0]);

  const params = {
    winRate: Math.min(1, Math.max(0, Number(win) / 100)),
    avgWinR: Math.max(0, Number(avgWin)),
    avgLossR: Math.max(0, Number(avgLoss)),
    riskPct: Math.max(0, Number(risk)),
    trades: count,
  };
  const valid = [win, avgWin, avgLoss, risk].every(
    (v) => v.trim() !== "" && Number.isFinite(Number(v)),
  );
  const result = valid ? simulateSpread(params) : null;

  const path = (curve: number[], lo: number, hi: number) =>
    curve
      .map((v, i) => {
        const x = (i / (curve.length - 1)) * W;
        const y = H - ((v - lo) / (hi - lo || 1)) * H;
        return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  const all = result?.curves.flat() ?? [1];
  const lo = Math.min(1, ...all);
  const hi = Math.max(1, ...all);
  const field = (label: string, value: string, set: (v: string) => void, step: string) => (
    <label className="space-y-1 text-meta text-muted-foreground">
      <span>{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-body">Series spread</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-body">
        <p className="text-meta text-muted-foreground">
          One trade says nothing, a series does. Same edge, 15 runs: the spread between them is
          chance. Illustration, not a forecast.
        </p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {field("Win rate %", win, setWin, "1")}
          {field("Avg winner R", avgWin, setAvgWin, "0.1")}
          {field("Avg loser R", avgLoss, setAvgLoss, "0.1")}
          {field("Risk % per trade", risk, setRisk, "0.1")}
        </div>
        <label className="block space-y-1 text-meta text-muted-foreground">
          <span>Trades (20–500): {count}</span>
          <input
            type="range"
            min={20}
            max={500}
            step={10}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="w-full accent-[var(--text-2)] focus-ring"
          />
        </label>
        {own && isTracking(own.count) && (
          <p className="text-meta text-warn-text">
            {"<20 trades: tracking, not proven"} ({own.count} closed with a stop so far). The
            numbers above are a start, not your edge.
          </p>
        )}
        {result ? (
          <>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              aria-label={`15 equity curves over ${count} trades, ending between ${signed(result.summary.min)} and ${signed(result.summary.max)}`}
              className="h-48 w-full text-muted-foreground"
              preserveAspectRatio="none"
            >
              <line
                x1="0"
                x2={W}
                y1={H - ((1 - lo) / (hi - lo || 1)) * H}
                y2={H - ((1 - lo) / (hi - lo || 1)) * H}
                stroke="currentColor"
                strokeOpacity="0.5"
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
              {result.curves.map((curve, i) => (
                <path
                  key={i}
                  d={path(curve, lo, hi)}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.55"
                  strokeWidth="1.25"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            <p className="font-mono text-meta tabular-nums">
              After {count} trades: min {signed(result.summary.min)} · median{" "}
              {signed(result.summary.median)} · max {signed(result.summary.max)}
            </p>
          </>
        ) : (
          <p className="text-meta text-muted-foreground">Fill in all four numbers.</p>
        )}
        <p className="text-meta text-muted-foreground">illustration, not a forecast</p>
      </CardContent>
    </Card>
  );
}
