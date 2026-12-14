/**
 * Plan discipline: decision quality judged apart from the result. Followed-plan trades are
 * compared with broken-plan trades as groups; the "broke it and won" cell is the one to watch.
 */
import { summarizeGroup, tradeR, type AnnotatedTrade } from "@cronix/journal-core";

export interface JudgedTrade {
  trade: AnnotatedTrade;
  followed: boolean | null;
  emotion: string | null;
}

export function disciplineReport(items: JudgedTrade[]) {
  const closed = items.filter((i) => i.trade.status !== "open");
  const followed = closed.filter((i) => i.followed === true);
  const broken = closed.filter((i) => i.followed === false);
  const won = (i: JudgedTrade) => i.trade.status === "win";
  const cell = (group: JudgedTrade[], win: boolean) => {
    const ts = group.filter((i) => won(i) === win);
    return { trades: ts.length, netPnl: ts.reduce((s, i) => s + i.trade.netPnl, 0) };
  };
  const emotions = new Map<string, AnnotatedTrade[]>();
  for (const i of closed)
    if (i.emotion) emotions.set(i.emotion, [...(emotions.get(i.emotion) ?? []), i.trade]);
  const mistakes = new Map<string, number>();
  for (const i of broken)
    for (const m of i.trade.annotations?.mistakes ?? [])
      mistakes.set(m, (mistakes.get(m) ?? 0) + 1);
  return {
    judged: followed.length + broken.length,
    unjudged: closed.length - followed.length - broken.length,
    followedRate:
      followed.length + broken.length ? followed.length / (followed.length + broken.length) : null,
    followed: summarizeGroup(followed.map((i) => i.trade)),
    broken: summarizeGroup(broken.map((i) => i.trade)),
    matrix: {
      followedWin: cell(followed, true),
      followedLoss: cell(followed, false),
      brokenWin: cell(broken, true),
      brokenLoss: cell(broken, false),
    },
    emotions: [...emotions]
      .map(([emotion, ts]) => ({ emotion, ...summarizeGroup(ts) }))
      .sort((a, b) => b.trades - a.trades),
    brokenMistakes: [...mistakes]
      .map(([mistake, count]) => ({ mistake, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  };
}

const NO_MISTAKE = "No mistake named";

/** B-127: followed vs broken plans over a sample, with what the broken ones cost. */
export function mirrorSplit(items: JudgedTrade[]) {
  const side = (group: JudgedTrade[]) => {
    const closed = group.filter((i) => i.trade.status !== "open");
    const rs = closed.flatMap((i) => {
      const r = tradeR(i.trade);
      return r === null ? [] : [r];
    });
    const sumR = rs.reduce((a, b) => a + b, 0);
    return {
      trades: closed.length,
      winRate: closed.length
        ? closed.filter((i) => i.trade.status === "win").length / closed.length
        : null,
      expectancyR: rs.length ? sumR / rs.length : null,
      sumR,
      netPnl: closed.reduce((a, i) => a + i.trade.netPnl, 0),
    };
  };
  const followed = items.filter((i) => i.followed === true);
  const broken = items.filter((i) => i.followed === false);
  const b = side(broken);
  const costs = new Map<string, JudgedTrade[]>();
  for (const i of broken.filter((x) => x.trade.status !== "open")) {
    const mistake = i.trade.annotations?.mistakes?.[0] ?? NO_MISTAKE;
    costs.set(mistake, [...(costs.get(mistake) ?? []), i]);
  }
  return {
    followed: side(followed),
    broken: b,
    // what the sample would read without the plan-breaking trades
    gap: { netPnl: -b.netPnl, r: -b.sumR },
    costByMistake: [...costs]
      .map(([mistake, group]) => {
        const s = side(group);
        return { mistake, trades: s.trades, sumR: s.sumR, netPnl: s.netPnl };
      })
      .sort((x, y) => x.sumR - y.sumR),
  };
}
