"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { ChartFrame } from "@/components/charts/chart-frame";
import { tooltipStyle, useVizTokens } from "@/components/charts/tokens";
import { rHistogram } from "@/lib/backtest-charts";
import type { BacktestTrade } from "./types";

const axisTick = (ink: string) => ({ fill: ink, fontSize: 12 });

/** R distribution and MAE/MFE of a session. Wins use the profit colour, losses the loss colour. */
export function SessionCharts({ trades }: { trades: BacktestTrade[] }) {
  const tokens = useVizTokens();
  const bins = useMemo(() => rHistogram(trades.map((t) => t.r)), [trades]);
  const groups = useMemo(() => {
    const point = (t: BacktestTrade) => ({ x: t.maeR, y: t.mfeR, r: t.r, n: t.contract });
    return [trades.filter((t) => t.r > 0).map(point), trades.filter((t) => t.r <= 0).map(point)];
  }, [trades]);
  if (!tokens) return <div className="h-64" />;
  if (trades.length < 2)
    return (
      <p className="mb-3 text-meta text-muted-foreground">
        Diagramme erscheinen ab 2 Trades in dieser Session.
      </p>
    );
  return (
    <div className="mb-4 grid gap-4 md:grid-cols-2">
      <section aria-label="R-Verteilung">
        <h3 className="mb-1 text-sm font-medium">R-Verteilung</h3>
        <ChartFrame height={240}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={bins}
              margin={{ top: 8, right: 12, bottom: 4, left: 0 }}
              aria-label="Anzahl Trades je R-Bereich in Schritten von 0,5R"
            >
              <CartesianGrid stroke={tokens.gridline} vertical={false} />
              <XAxis
                dataKey="label"
                tick={axisTick(tokens.inkMuted)}
                tickLine={false}
                axisLine={{ stroke: tokens.baseline }}
                interval="preserveStartEnd"
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                width={32}
                tick={axisTick(tokens.inkMuted)}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: tokens.gridline }}
                content={({ active, payload }) => {
                  const b = payload?.[0]?.payload as (typeof bins)[number] | undefined;
                  return active && b ? (
                    <div style={tooltipStyle(tokens)}>
                      <p>
                        {b.from}R bis {b.to}R
                      </p>
                      <p>
                        {b.count} {b.count === 1 ? "Trade" : "Trades"}
                      </p>
                    </div>
                  ) : null;
                }}
              />
              <Bar dataKey="count" isAnimationActive={false} radius={[3, 3, 0, 0]}>
                {bins.map((b) => (
                  <Cell key={b.from} fill={b.from >= 0 ? tokens.profitFill : tokens.loss} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>
      </section>
      <section aria-label="MAE gegen MFE">
        <h3 className="mb-1 text-sm font-medium">MAE / MFE</h3>
        <ChartFrame height={240}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart
              margin={{ top: 8, right: 16, bottom: 4, left: 0 }}
              aria-label="Größte Gegenbewegung (MAE) gegen größte Gewinnbewegung (MFE) je Trade in R"
            >
              <CartesianGrid stroke={tokens.gridline} />
              <XAxis
                type="number"
                dataKey="x"
                name="MAE"
                domain={[0, "auto"]}
                tickFormatter={(n: number) => `${+n.toFixed(2)}R`}
                tick={axisTick(tokens.inkMuted)}
                tickLine={false}
                axisLine={{ stroke: tokens.baseline }}
              />
              <YAxis
                type="number"
                dataKey="y"
                name="MFE"
                domain={[0, "auto"]}
                width={44}
                tickFormatter={(n: number) => `${+n.toFixed(2)}R`}
                tick={axisTick(tokens.inkMuted)}
                tickLine={false}
                axisLine={false}
              />
              <ZAxis range={[44, 44]} />
              <ReferenceLine x={1} stroke={tokens.inkMuted} strokeDasharray="3 3" />
              <Tooltip
                cursor={{ strokeDasharray: "3 3", stroke: tokens.inkMuted }}
                content={({ active, payload }) => {
                  const p = payload?.[0]?.payload as
                    { x: number; y: number; r: number; n: string } | undefined;
                  return active && p ? (
                    <div style={tooltipStyle(tokens)}>
                      <p>
                        {p.n} · {p.r >= 0 ? "+" : ""}
                        {p.r.toFixed(2)}R
                      </p>
                      <p>MAE {p.x.toFixed(2)}R</p>
                      <p>MFE {p.y.toFixed(2)}R</p>
                    </div>
                  ) : null;
                }}
              />
              {groups.map((data, i) => (
                <Scatter
                  key={i}
                  data={data}
                  name={i === 0 ? "Gewinner" : "Verlierer"}
                  shape="circle"
                  fill={i === 0 ? tokens.profitFill : tokens.loss}
                  fillOpacity={0.7}
                  stroke={i === 0 ? tokens.profit : tokens.loss}
                  isAnimationActive={false}
                />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
        </ChartFrame>
        <p className="mt-1 text-meta text-muted-foreground">
          Grüne Punkte sind Gewinner, rote Verlierer. Die gestrichelte Linie markiert 1R
          Gegenbewegung.
        </p>
      </section>
    </div>
  );
}
