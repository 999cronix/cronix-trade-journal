import Link from "next/link";
import { FlaskConical } from "lucide-react";
import type { compareBacktestLive, sideStats } from "@/lib/backtest-vs-live";
import { cn, fmtNumber } from "@/lib/utils";

type Stats = ReturnType<typeof sideStats>;

export interface PlaybookExpectancy {
  backtest: Stats;
  live: Stats;
  verdict: ReturnType<typeof compareBacktestLive>["verdict"];
}

export interface PlaybookReference {
  id: string;
  sessionId: string;
  contract: string;
  direction: string;
  entryAt: number;
  r: number;
  pnl: number;
}

const r = (n: number | null) => (n === null ? "–" : `${fmtNumber(n, 2)}R`);

/** Playbook card: backtest expectancy next to live expectancy (both in R) and shared practice trades. */
export function PlaybookExpectancyBlock({
  expectancy,
  references,
}: {
  expectancy: PlaybookExpectancy;
  references: PlaybookReference[];
}) {
  const { backtest, live, verdict } = expectancy;
  if (!backtest.trades && !live.trades) return null;
  return (
    <div className="space-y-1.5 rounded-md border bg-muted/40 p-2 text-meta">
      <div className="flex items-center gap-1.5 font-medium">
        <FlaskConical className="size-3.5" /> Backtest vs. live expectancy
      </div>
      <dl className="grid grid-cols-2 gap-2 tabular-nums">
        {(
          [
            ["Backtest", backtest],
            ["Live", live],
          ] as const
        ).map(([label, s]) => (
          <div key={label}>
            <dt className="text-muted-foreground">
              {label} · {s.trades} trades
            </dt>
            <dd className="font-mono text-body font-semibold">{r(s.avgR)}</dd>
          </div>
        ))}
      </dl>
      <p
        className={cn(
          "text-muted-foreground",
          verdict.kind === "weaker" && "text-loss-text",
          verdict.kind === "holds" && "text-profit-text",
        )}
      >
        {verdict.text}
      </p>
      {references.length > 0 && (
        <div>
          <div className="text-muted-foreground">Reference trades (Backtest)</div>
          <ul className="space-y-0.5">
            {references.map((ref) => (
              <li key={ref.id}>
                <Link
                  href={`/backtest?session=${ref.sessionId}`}
                  className="flex justify-between gap-2 hover:underline"
                >
                  <span>
                    {ref.contract} {ref.direction.toLowerCase()} ·{" "}
                    {new Date(ref.entryAt).toISOString().slice(0, 10)}
                  </span>
                  <span className="font-mono tabular-nums">{r(ref.r)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
