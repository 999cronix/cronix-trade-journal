"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonetaryValue } from "@/components/privacy";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { postJson, useApi } from "@/lib/use-api";
import { cn, fmtMoney, pnlClass } from "@/lib/utils";
import type { ContextBucket } from "@/app/api/market-context/route";

type Payload = Record<
  "session" | "trend" | "volatility" | "read" | "weekType" | "month",
  ContextBucket[]
>;

const GROUPS: [keyof Payload, string][] = [
  ["session", "Session (time of entry)"],
  ["trend", "Trend (journal)"],
  ["volatility", "Volatility (journal)"],
  ["read", "Your read"],
  ["weekType", "Week type"],
  ["month", "Month"],
];

/**
 * Reports → how your trades did in each kind of market. Every row names its trade count (and
 * weeks), and anything under 20 trades is marked as still being tracked.
 */
export function MarketContext({ query }: { query: string }) {
  const { data } = useApi<Payload>(`/api/market-context?${query}`);
  const [fill, setFill] = useState("");
  if (!data) return null;
  async function fillExcursions() {
    setFill("Working…");
    try {
      const r = await postJson<{ estimated: number; skipped: number }>(
        "/api/market-data/auto-estimate",
        {},
      );
      setFill(`${r.estimated} trades estimated, ${r.skipped} without market data`);
    } catch (cause) {
      setFill(cause instanceof Error ? cause.message : "Failed.");
    }
  }
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-body">By market phase and week type</CardTitle>
        <span className="flex items-center gap-2 text-meta text-muted-foreground">
          {fill}
          <Button size="sm" variant="outline" onClick={() => void fillExcursions()}>
            Fill MAE/MFE from market data
          </Button>
        </span>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {GROUPS.map(([key, title]) => (
          <div key={key} className="space-y-1">
            <div className="text-meta text-muted-foreground">{title}</div>
            {data[key].length === 0 && (
              <p className="text-meta text-muted-foreground">
                {key === "weekType"
                  ? "Filled from now on, week by week."
                  : key === "read"
                    ? "Set “Your read” on a trade."
                    : "No market data for these trades."}
              </p>
            )}
            {data[key].map((b) => (
              <div key={b.key} className="flex items-baseline justify-between gap-2 text-body">
                <span>
                  {b.key}
                  <span className="ml-1 text-meta text-muted-foreground">
                    {b.trades} tr{key === "weekType" ? ` · ${b.weeks} wk` : ""}
                    {b.trades < 20 ? " · tracking" : ""}
                  </span>
                </span>
                <span className="font-mono text-meta tabular-nums">
                  {b.winRate === null ? "–" : `${Math.round(b.winRate * 100)}%`}{" "}
                  <span className={cn(pnlClass(b.netPnl))}>
                    <MonetaryValue>{fmtMoney(b.netPnl)}</MonetaryValue>
                  </span>
                </span>
              </div>
            ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
