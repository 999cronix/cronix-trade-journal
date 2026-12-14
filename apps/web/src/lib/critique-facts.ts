/**
 * The fact sheet an AI trade critique may use: the trade and its fills, the plan written
 * before it (with the plan-vs-actual gaps already computed), the symptoms the journal proved,
 * the trader's numbered rules and his own record with this setup. Every rule gets a tag
 * ([R1], [P1]) the answer has to cite. The knowledge base goes in separately (server/mentor).
 */
import type { AnswerShape } from "./mentor-check";
import { signalFacts } from "./mentor-signals";
import { planMetrics, planVsActual, pointValue, type Scenario } from "./trade-plan";

export interface CritiqueInput {
  trade: {
    symbol: string;
    direction: "long" | "short";
    status: string;
    netPnl: number;
    grossPnl: number;
    fees: number;
    avgEntry: number;
    avgExit: number | null;
    quantity: number;
    realizedR: number | null;
    stopLoss: number | null;
    profitTarget: number | null;
    rating: number | null;
    tags: string[];
    mistakes: string[];
    notes: string | null;
    followedPlan: boolean | null;
    emotion: string | null;
  };
  fills: { executedAt: string; side: string; quantity: number; price: number }[];
  plan: {
    thesis: string;
    entry: number | null;
    stop: number | null;
    target: number | null;
    size: number | null;
    riskAmount: number | null;
    scenarios: Scenario[];
    invalidation: string;
    management: string;
    emotion: string;
    checked: string[];
  } | null;
  rules: string[];
  playbook: { name: string; rules: string[] } | null;
  signals: string[];
  /** the market around the trade: "[Market] phase (journal): …" */
  market?: string;
  /** the trader's own results with this trade's setup and tags, e.g. "Playbook X: 24 trades…" */
  ownRecord: string[];
  multipliers?: Record<string, number>;
}

const n = (v: number | null | undefined, digits = 2) => (v == null ? "none" : v.toFixed(digits));

export function critiqueFacts(input: CritiqueInput): string {
  const { trade: t, plan } = input;
  const lines = [
    `TRADE: ${t.symbol} ${t.direction}, ${t.status}`,
    `Net P&L ${n(t.netPnl)} (gross ${n(t.grossPnl)}, fees ${n(t.fees)}), realised R ${n(t.realizedR)}`,
    `Avg entry ${t.avgEntry} -> avg exit ${t.avgExit ?? "open"}, size ${t.quantity}`,
    `Stop recorded ${t.stopLoss ?? "none"}, target recorded ${t.profitTarget ?? "none"}`,
    `Plan followed (trader's verdict): ${t.followedPlan === null ? "not judged" : t.followedPlan ? "yes" : "no"} | state of mind: ${t.emotion ?? "not recorded"}`,
    `Rating ${t.rating ?? "none"} | tags: ${t.tags.join(", ") || "none"} | mistakes: ${t.mistakes.join(", ") || "none"}`,
    `Trader's notes: ${t.notes?.trim() || "none"}`,
    `FILLS:`,
    ...input.fills.map((f) => `- ${f.executedAt} ${f.side} ${f.quantity} @ ${f.price}`),
  ];
  if (plan) {
    const levels = { direction: t.direction, ...plan };
    const perPoint = pointValue(t.symbol, input.multipliers);
    const m = planMetrics(levels, perPoint);
    const gap = planVsActual(levels, m.riskUsd, {
      direction: t.direction,
      avgEntry: t.avgEntry,
      avgExit: t.avgExit,
      quantity: t.quantity,
      netPnl: t.netPnl,
      stopLoss: t.stopLoss,
    });
    lines.push(
      `[Plan] written before the trade:`,
      `Thesis: ${plan.thesis.trim() || "none"}`,
      `Planned entry ${plan.entry ?? "none"}, stop ${plan.stop ?? "none"}, target ${plan.target ?? "none"}, size ${plan.size ?? "none"}, planned R:R ${n(m.rr)}, planned risk ${n(m.riskUsd)}`,
      `Invalidation: ${plan.invalidation || "none"} | Management: ${plan.management || "none"}`,
      ...plan.scenarios.filter((s) => s.if || s.then).map((s) => `If ${s.if} then ${s.then}`),
      `State of mind before: ${plan.emotion || "not recorded"} | rules ticked before entry: ${plan.checked.length}`,
      `[Gap] plan vs actual: same direction ${gap.sameDirection ? "yes" : "NO"}, entry slippage ${n(gap.entrySlip)} points (positive = worse), size difference ${n(gap.sizeDiff)}, stop moved ${gap.stopMoved ? "yes" : "no"}, R on planned risk ${n(gap.r)}`,
    );
  } else lines.push(`[Plan] none was written for this trade.`);
  lines.push(signalFacts(input.signals));
  if (input.market) lines.push(input.market);
  lines.push(`RULES (standing):`, ...input.rules.map((r, i) => `[R${i + 1}] ${r}`));
  if (input.playbook?.rules.length)
    lines.push(
      `STRATEGY ${input.playbook.name}:`,
      ...input.playbook.rules.map((r, i) => `[P${i + 1}] ${r}`),
    );
  if (input.ownRecord.length)
    lines.push(`YOUR RECORD (all closed trades in the journal):`, ...input.ownRecord);
  return lines.join("\n");
}

/** One line per bucket of the trader's own record, with the sample size spelled out. */
export const recordLines = (
  label: string,
  buckets: { key: string; trades: number; netPnl: number; winRate: number | null }[],
) =>
  buckets.map(
    (b) =>
      `${label} "${b.key}": ${b.trades} trades, win rate ${b.winRate === null ? "n/a" : `${Math.round(b.winRate * 100)}%`}, net ${b.netPnl.toFixed(2)}${b.trades < 20 ? " (under 20 trades: tracking, not proven)" : ""}`,
  );

export const CRITIQUE_TASK = `Critique this ONE trade. Judge the decision, not the P&L.
In <analysis>, in this order:
1. Plan vs execution from [Gap]. If no plan was written, that is the finding.
2. Rules [R#] / [P#]: which were clearly kept or broken, and which fact shows it. Unclear = leave out.
3. Each item in [Signals]: symptom -> cause -> concept [KB:id] -> fix. Use the execution rules that fit the instrument (see source-routing).
4. If YOUR RECORD covers this setup, tag, market phase or week type, compare it with the knowledge and state the trade count (and weeks). Never conclude from one week or a small sample.
5. Pick the one fix that would have changed this trade most.
In <answer>: at most 3 bullets, the first one is the plan-vs-execution verdict, then one line "Next: <one mechanical instruction for the next time this setup appears>". Under 80 words in total. Cite [R#], [P#] or [KB:id] where you use them.
If the trade is still open or has no exit, answer only "Not judgeable: <reason>."`;

export const CRITIQUE_SHAPE: AnswerShape = { maxBullets: 3, maxWords: 95, nextPrefix: "Next:" };
