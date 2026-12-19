"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { OctagonAlert, TriangleAlert } from "lucide-react";
import { fmtPct } from "@/lib/rulebook";
import { useRulebook } from "@/lib/use-rulebook";
import { cn } from "@/lib/utils";
import { useRedact } from "@/lib/use-money";

type Kind = "drawdown" | "window" | "bigWeek" | "rules";

function Banner({
  tone,
  title,
  href,
  children,
}: {
  tone: "warn" | "red";
  title: string;
  href: string;
  children: React.ReactNode;
}) {
  const Icon = tone === "red" ? OctagonAlert : TriangleAlert;
  return (
    <div
      role={tone === "red" ? "alert" : "status"}
      className={cn(
        "rounded-lg border p-3 text-body",
        tone === "red"
          ? "border-loss/50 bg-loss/10 text-loss-text"
          : "border-warn-border bg-warn-bg text-foreground",
      )}
    >
      <div className="flex items-center gap-2 font-semibold">
        <Icon className={cn("size-4", tone === "warn" && "text-warn-text")} /> {title}
        <Link
          href={href}
          className="ml-auto text-meta font-normal text-link underline-offset-4 hover:underline"
        >
          Rules
        </Link>
      </div>
      <div className="mt-1 space-y-0.5">{children}</div>
    </div>
  );
}

/**
 * What the rulebook says about today: the drawdown line (WB-03), the half-size window and a big
 * week (WB-05), and the if-then rule for a strong week (WB-06). Shows nothing when all is quiet.
 */
export function RuleBanners({ show }: { show: Kind[] }) {
  const redact = useRedact();
  const accounts = useSearchParams().get("accounts");
  const { data } = useRulebook(accounts && !accounts.includes(",") ? accounts : null);
  if (!data) return null;
  const { rulebook: rb, status } = data;
  const dd = status.drawdown;
  return (
    <>
      {show.includes("drawdown") && (dd.level === "yellow" || dd.level === "red") && (
        <Banner
          tone={dd.level === "red" ? "red" : "warn"}
          title={`Drawdown ${fmtPct(dd.ddPct)} of ${fmtPct(rb.maxDrawdownPct ?? 0)}`}
          href="/rules#WB-03"
        >
          <p>{redact(dd.message)}</p>
        </Banner>
      )}
      {show.includes("window") && status.window.active && (
        <Banner tone="warn" title={redact(status.window.message)} href="/rules#WB-05">
          {status.window.reference !== null && status.window.allowed !== null && (
            <p>
              {redact(
                `Reference risk $${Math.round(status.window.reference)}, up to $${Math.round(status.window.allowed)} per trade in this window.`,
              )}
            </p>
          )}
          {status.window.warnings.map((w) => (
            <p key={w}>{redact(w)}</p>
          ))}
        </Banner>
      )}
      {show.includes("window") && status.lowWr.active && (
        <Banner tone="warn" title="Low win rate" href="/rules#WB-05">
          <p>{status.lowWr.message}</p>
        </Banner>
      )}
      {show.includes("bigWeek") && status.bigWeek && (
        <Banner tone="warn" title={redact(status.bigWeek)} href="/rules#WB-05">
          <p>Strong weeks are when size creeps up.</p>
        </Banner>
      )}
      {show.includes("rules") && status.weekGainActive && status.rules.weekGain && (
        <Banner tone="warn" title="Strong week" href="/rules#WB-06">
          <p>Your rule: {redact(status.rules.weekGain)}</p>
        </Banner>
      )}
    </>
  );
}
