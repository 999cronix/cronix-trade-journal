/**
 * Stefan-B mind questions answered right before entering a trade. Taken from
 * knowledge/mentor.md (setup-filter, psy-*, risk-sizing). Since WB-16 they are Yes/No questions:
 * a No means no trade. Answers live in `mind_json` as { v: 2, [id]: "yes" | "no" }; plans without
 * `v` hold the old free-text answers and keep working.
 */
export interface MindQuestion {
  id: string;
  text: string;
  source: string;
  /** What a "No" means in plain words; becomes the reason when the trade is skipped. */
  no?: string;
}

export const MIND_QUESTIONS: MindQuestion[] = [
  {
    id: "criteria",
    text: "Does the setup match my criteria exactly, and can I state the reason in one sentence?",
    source: "setup-filter",
    no: "Setup does not match my criteria",
  },
  {
    id: "structure",
    text: "Am I entering because of structure, not because of how I feel?",
    source: "setup-filter",
    no: "Entering on feeling, not on structure",
  },
  {
    id: "would-take-anyway",
    text: "Would I take this trade even if my last 3 trades had not happened?",
    source: "psy-revenge",
    no: "Would not take it without my last 3 trades",
  },
  {
    id: "fomo",
    text: "Am I free of FOMO, not chasing price?",
    source: "psy-fomo",
    no: "Chasing price (FOMO)",
  },
  {
    id: "revenge",
    text: "Is my last loss closed out, with no urge to win it back?",
    source: "psy-tilt",
    no: "Last loss is not closed out (revenge, tilt)",
  },
  {
    id: "risk",
    text: "Is the risk fixed at 1% or less, sized by the tool, and am I fine losing all of it?",
    source: "risk-sizing",
    no: "Not at ease with the risk (fear of the loss means the size is too big)",
  },
];

/** WB-04 question 7: only asked while positions are open. */
export const OPEN_RISK_ID = "open-risk";
export const MIND_IDS: string[] = [...MIND_QUESTIONS.map((q) => q.id), OPEN_RISK_ID];

export interface OpenContext {
  count: number;
  sameBet: { groupName: string; direction: "long" | "short"; suggestPct: number } | null;
}

/**
 * The questions with the risk cap from the rulebook (WB-01) in the risk question, instead of a
 * fixed 1%. Ids and order of the six never change. With open positions a seventh question about
 * the open risk and the same bet follows (WB-04).
 */
export function mindQuestions(maxRiskPct = 1, open?: OpenContext): MindQuestion[] {
  const cap = `${Math.round(maxRiskPct * 100) / 100}%`;
  const list = MIND_QUESTIONS.map((q) =>
    q.id === "risk"
      ? {
          ...q,
          text: `Is the risk fixed at ${cap} or less, sized by the tool, and am I fine losing all of it?`,
        }
      : q,
  );
  if (!open || open.count === 0) return list;
  const bet = open.sameBet;
  return [
    ...list,
    {
      id: OPEN_RISK_ID,
      source: "risk-open",
      no: bet
        ? "Same bet as an open position, not sized as one"
        : "Not at ease with the total open risk",
      text: bet
        ? `This is the same bet as your open ${bet.groupName} ${bet.direction}. Is it sized as one bet (about ${bet.suggestPct}% each)?`
        : `With ${open.count} open ${open.count === 1 ? "position" : "positions"}: am I fine with the total open risk with this trade added?`,
    },
  ];
}

/** 2 once the answers are Yes/No; 1 for old free-text answers. */
export const mindVersion = (mind: Record<string, string>): 1 | 2 => (mind.v === "2" ? 2 : 1);

/** The reason text of a skipped trade: the question that was answered No. */
export const noReason = (id: string): string =>
  mindQuestions(1, { count: 1, sameBet: null }).find((q) => q.id === id)?.no ?? id;

/**
 * `open` lists unanswered question ids, `no` the ones answered No. The gate opens when all are
 * answered Yes (old plans: answered at all) or a skip reason exists. Question 7 counts only with
 * `openPositions`; a No on it blocks wherever it is stored.
 */
export function mindGate(
  plan: { mind: Record<string, string>; mindSkip: string },
  opts: { openPositions?: boolean } = {},
): {
  open: string[];
  no: string[];
  ok: boolean;
} {
  const ids = opts.openPositions ? MIND_IDS : MIND_QUESTIONS.map((q) => q.id);
  const v2 = mindVersion(plan.mind) === 2;
  const answered = (id: string) =>
    v2 ? ["yes", "no"].includes(plan.mind[id] ?? "") : (plan.mind[id] ?? "").trim() !== "";
  const open = ids.filter((id) => !answered(id));
  const no = v2 ? MIND_IDS.filter((id) => plan.mind[id] === "no") : [];
  return { open, no, ok: (open.length === 0 && no.length === 0) || plan.mindSkip.trim() !== "" };
}
