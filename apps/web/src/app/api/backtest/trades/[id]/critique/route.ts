import { eq } from "drizzle-orm";
import { backtestSessions, backtestTrades, db, playbooks } from "@/db";
import { handler, ok, requireValue } from "@/server/api";
import { selectKnowledge } from "@/server/kb-index";
import { runMentor } from "@/server/mentor";
import { getSetting } from "@/server/settings";
import { phaseFor, phaseText } from "@/server/market-phase";
import { getPlanRules } from "@/server/plans";
import { CONTRACTS, isContract } from "@/lib/backtest";
import { CRITIQUE_SHAPE, CRITIQUE_TASK, critiqueFacts, recordLines } from "@/lib/critique-facts";
import { instrumentClass } from "@/lib/kb";
import { tradeSignals } from "@/lib/mentor-signals";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/backtest/trades/:id/critique -> the mentor's critique of one replay trade. The order
 * ticket is the plan (entry, stop, target, size); the review fields are the trader's view.
 */
export const POST = handler(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  const t = db.select().from(backtestTrades).where(eq(backtestTrades.id, id)).get();
  requireValue(t, "Backtest trade not found.");
  const session = db
    .select()
    .from(backtestSessions)
    .where(eq(backtestSessions.id, t.sessionId))
    .get()!;
  const symbol = isContract(t.contract) ? CONTRACTS[t.contract].symbol : session.symbol;
  const direction = t.direction === "LONG" ? "long" : "short";
  const openedAt = new Date(t.entryAt).toISOString();
  const book = t.playbookId
    ? db.select().from(playbooks).where(eq(playbooks.id, t.playbookId)).get()
    : undefined;
  const mistakes = t.mistakes
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
  const plan = { entry: t.entry, stop: t.stop, target: t.target, size: t.contracts };
  const signals = tradeSignals({
    symbol,
    direction,
    netPnl: t.pnl,
    avgEntry: t.entry,
    avgExit: t.exit,
    quantity: t.contracts,
    realizedR: t.r,
    stopLoss: t.stop,
    openedAt,
    followedPlan: t.followedPlan ?? null,
    plan,
  });
  // his record with this setup in the backtester
  const sameSetup = book
    ? db.select().from(backtestTrades).where(eq(backtestTrades.playbookId, book.id)).all()
    : [];
  const ownRecord = book
    ? recordLines("Backtest setup", [
        {
          key: book.name,
          trades: sameSetup.length,
          netPnl: sameSetup.reduce((s, x) => s + x.pnl, 0),
          winRate: sameSetup.length
            ? sameSetup.filter((x) => x.pnl > 0).length / sameSetup.length
            : null,
        },
      ])
    : [];
  const notes = [
    t.bias && `Bias before entry: ${t.bias}`,
    t.notes && `Notes: ${t.notes}`,
    t.thoughts && `Thoughts after the trade: ${t.thoughts}`,
    t.learnings && `Lesson he wrote: ${t.learnings}`,
  ]
    .filter(Boolean)
    .join("\n");
  const facts = [
    "This is a BACKTEST trade in the replay trainer: no real money, no live pressure.",
    critiqueFacts({
      trade: {
        symbol: `${t.contract} (${symbol})`,
        direction,
        status: t.pnl > 0 ? "win" : t.pnl < 0 ? "loss" : "breakeven",
        netPnl: t.pnl,
        grossPnl: t.pnl + t.commission,
        fees: t.commission,
        avgEntry: t.entry,
        avgExit: t.exit,
        quantity: t.contracts,
        realizedR: t.r,
        stopLoss: t.stop,
        profitTarget: t.target,
        rating: null,
        tags: [],
        mistakes,
        notes: notes || null,
        followedPlan: t.followedPlan ?? null,
        emotion: t.emotion ?? null,
      },
      // a take-profit ladder shows as its partial closes
      fills: [
        {
          executedAt: openedAt,
          side: direction === "long" ? "buy" : "sell",
          quantity: t.contracts,
          price: t.entry,
        },
        ...(t.exitsJson
          ? (JSON.parse(t.exitsJson) as { price: number; qty: number; at: number }[])
          : [{ price: t.exit, qty: t.contracts, at: t.exitAt }]
        ).map((x) => ({
          executedAt: new Date(x.at).toISOString(),
          side: direction === "long" ? "sell" : "buy",
          quantity: x.qty,
          price: x.price,
        })),
      ],
      plan: {
        thesis: t.bias,
        ...plan,
        riskAmount: null,
        scenarios: [],
        invalidation: "",
        management: "",
        emotion: "",
        checked: [],
      },
      rules: getPlanRules(),
      playbook: book ? { name: book.name, rules: JSON.parse(book.rulesJson) as string[] } : null,
      signals,
      market: `[Market] phase (journal): ${phaseText(await phaseFor(symbol, openedAt))} | exit reason: ${t.exitReason} | best excursion ${t.mfeR.toFixed(2)}R, worst ${t.maeR.toFixed(2)}R`,
      ownRecord,
    }),
  ].join("\n");
  const cls = instrumentClass([symbol]);
  const knowledge = selectKnowledge({
    terms: [...mistakes, t.emotion ?? "", book?.name ?? "", notes.slice(0, 600)],
    signals,
    cls,
  });
  const { text, unverified, sources } = await runMentor({
    task: CRITIQUE_TASK,
    facts,
    knowledge,
    traderRules: getSetting("aiKnowledge") ?? "",
    cls,
    shape: CRITIQUE_SHAPE,
  });
  return ok({ critique: text, unverified, sources });
});
