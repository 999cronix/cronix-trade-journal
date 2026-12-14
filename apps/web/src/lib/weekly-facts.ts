/** Fact sheet and task for the weekly review: the journal counts, the AI only phrases. */
import type { disciplineReport } from "./discipline";
import type { AnswerShape } from "./mentor-check";
import { signalFacts } from "./mentor-signals";
import { waitedShare } from "./inline-review";

export function weeklyFacts(
  from: string,
  to: string,
  d: ReturnType<typeof disciplineReport>,
  breakerDays: number,
  signals: string[] = [],
): string {
  const pct = (n: number | null) => (n === null ? "n/a" : `${Math.round(n * 100)}%`);
  const m = d.matrix;
  return [
    `WEEK ${from} to ${to}`,
    `Closed trades: ${d.followed.trades + d.broken.trades + d.unjudged} (${d.unjudged} not judged)`,
    `Plan followed: ${pct(d.followedRate)} of ${d.judged} judged trades`,
    `Followed: ${d.followed.trades} trades, net ${d.followed.netPnl.toFixed(2)}, win ${pct(d.followed.winRate)}`,
    `Broken: ${d.broken.trades} trades, net ${d.broken.netPnl.toFixed(2)}, win ${pct(d.broken.winRate)}`,
    `Broke the plan and won: ${m.brokenWin.trades} (net ${m.brokenWin.netPnl.toFixed(2)})`,
    `Mistakes behind broken plans: ${d.brokenMistakes.map((x) => `${x.mistake} ${x.count}x`).join(", ") || "none named"}`,
    `State of mind: ${d.emotions.map((e) => `${e.emotion} ${e.trades} trades net ${e.netPnl.toFixed(2)}`).join("; ") || "not recorded"}`,
    `Days the circuit breaker tripped: ${breakerDays}`,
    // the sample verdict is the journal's call, not the model's
    d.judged < 3
      ? `Sample: too small (${d.judged} judged trades), no pattern can be named`
      : `Sample: ${d.judged} judged trades`,
    signalFacts(signals),
  ].join("\n");
}

/** WB-22/23: how many entries were waited for, and the days spent waiting instead of forcing. */
export function processFacts(input: {
  entryTypes: (string | null)[];
  waitedTargetPct: number;
  noTradeDaysWaited: number;
}): string[] {
  const w = waitedShare(input.entryTypes, input.waitedTargetPct);
  const share =
    w.pct === null
      ? "no entry typed yet"
      : w.status === "tracking"
        ? `tracking: ${w.waited} waited, ${w.forced} forced (${Math.round(w.pct)}%), a verdict needs 10 typed entries`
        : `${Math.round(w.pct)}% waited (${w.waited} waited, ${w.forced} forced), target ${input.waitedTargetPct}%${w.status === "below" ? ", below target" : ""}`;
  return [
    `Entries: ${share}`,
    `Disciplined no-trade days (waited for the setup): ${input.noTradeDaysWaited}`,
  ];
}

export const WEEKLY_TASK = `Write this trader's weekly review. Judge execution, not profit.
In <analysis>: how well was the plan followed; which mistake or state of mind repeated; run each [Signals] item through symptom -> cause -> concept [KB:id] -> fix. One week is never proof: name patterns only as "watch", never as "this setup stopped working".
In <answer>: at most 3 bullets, then exactly one line "Next week: <one task>". The task is ONE action aimed at the most repeated mistake (the repeating mistake is next week's single job), not a list. Under 90 words in total.
If the facts say the sample is too small, write one bullet saying so, and make the task "judge every trade with plan followed yes/no".`;

export const WEEKLY_SHAPE: AnswerShape = { maxBullets: 3, maxWords: 100, nextPrefix: "Next week:" };
