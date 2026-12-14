import {
  byDuration,
  byHour,
  byMistake,
  byPlaybook,
  bySymbol,
  byTag,
  byWeekday,
  computeMetrics,
  type BucketStats,
} from "@cronix/journal-core";
import { bad, handler, ok } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import { selectKnowledge, tablesForQuestion, type AskTable } from "@/server/kb-index";
import { runMentor } from "@/server/mentor";
import { getSetting } from "@/server/settings";
import { aiErrorStatus } from "@/lib/ai-settings";
import { instrumentClass } from "@/lib/kb";
import { ASK_SHAPE, ASK_TASK } from "@/lib/mentor-tasks";
import { queryTrades } from "@/server/trades-query";
import { accountContext, readAiRequest } from "@/server/ai-scope";

const bucketBlock = (title: string, buckets: BucketStats[]): string =>
  buckets.length === 0
    ? ""
    : `${title}:\n${buckets
        .map(
          (b) =>
            `  ${b.key}: ${b.trades} trades, net ${b.netPnl.toFixed(2)}, win ${b.winRate === null ? "n/a" : `${(b.winRate * 100).toFixed(0)}%`}`,
        )
        .join("\n")}\n`;

/**
 * "Ask your journal" — natural-language questions answered from the trader's
 * own aggregates. The same questions an agent can ask through the MCP tools.
 */
export const POST = handler(async (request: Request) => {
  const scope = readAiRequest(await readJsonBody(request), "question");
  const regenerate = new URL(request.url).searchParams.get("regenerate") === "1";
  const { question, timeZone, filters } = scope;

  const { trades } = queryTrades(filters);
  if (trades.length === 0) return bad("No trades match the selected accounts and filters");
  const m = computeMetrics(trades, { timeZone });

  // only the tables the question is about; a question that names none gets all of them
  const tables = tablesForQuestion(question);
  const tableBlocks: Record<AskTable, () => string> = {
    symbol: () => bucketBlock("By symbol (top 12)", bySymbol(trades).slice(0, 12)),
    weekday: () => bucketBlock("By weekday", byWeekday(trades, timeZone)),
    hour: () => bucketBlock("By hour of open", byHour(trades, timeZone)),
    duration: () => bucketBlock("By holding time", byDuration(trades)),
    tag: () => bucketBlock("By tag", byTag(trades).slice(0, 12)),
    mistake: () => bucketBlock("By mistake", byMistake(trades).slice(0, 12)),
    playbook: () => bucketBlock("By playbook", byPlaybook(trades)),
  };
  const context = [
    scope.context,
    accountContext(trades, scope),
    `Overall: net ${m.netPnl.toFixed(2)} over ${m.closedTrades} closed trades (${m.tradingDays} days), win rate ${m.winRate === null ? "n/a" : `${(m.winRate * 100).toFixed(1)}%`}, profit factor ${m.profitFactorIsInfinite ? "inf" : (m.profitFactor?.toFixed(2) ?? "n/a")}, avg win ${m.avgWin?.toFixed(2) ?? "n/a"}, avg loss ${m.avgLoss?.toFixed(2) ?? "n/a"}, max drawdown ${m.maxDrawdown.toFixed(2)}, day win rate ${m.dayWinRate === null ? "n/a" : `${(m.dayWinRate * 100).toFixed(0)}%`}, fees ${m.fees.toFixed(2)}.`,
    ...tables.map((table) => tableBlocks[table]()),
  ].join("\n");

  const cls = instrumentClass([...new Set(trades.map((t) => t.symbol))]);
  const knowledge = selectKnowledge({
    terms: [question],
    signals: [],
    cls,
  });
  let mentor;
  try {
    mentor = await runMentor({
      task: ASK_TASK,
      facts: context,
      knowledge,
      traderRules: getSetting("aiKnowledge") ?? "",
      note: { tag: "question", text: question },
      cls,
      shape: ASK_SHAPE,
      regenerate,
      signal: request.signal,
    });
  } catch (error) {
    const status = aiErrorStatus(error);
    if (status) return bad((error as Error).message, status);
    throw error;
  }
  const { text: answer, unverified, sources, cachedAt } = mentor;

  return ok({ answer, unverified, sources, cachedAt, scope: scope.scope });
});
