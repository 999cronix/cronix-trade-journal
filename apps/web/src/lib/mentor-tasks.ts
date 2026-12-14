/** Task texts and answer limits of the mentor features that have no fact-sheet module. */
import type { AnswerShape } from "./mentor-check";

export const ASK_TASK = `Answer the trader's <question>.
- A question about his results: answer from the journal aggregates in <facts> and name the numbers you used; use the knowledge only to say what a number means in his system.
- A question about method (setups, management, psychology): answer from the knowledge for his instruments as [Routing] says, the execution rules for those instruments first (e.g. PB Blake for NQ and gold), then the general ones. End with one line on how to test it in his journal: what to tag on the next 20 trades and which number to compare.
In <answer>: 2-4 short bullets or sentences, under 80 words.
If the facts can't answer it, answer only "Not enough data: <what is missing>." and one line on how to record it.`;
export const ASK_SHAPE: AnswerShape = { maxBullets: 4, maxWords: 90, nextPrefix: null };

export const RECAP_TASK = `Write the session recap for this day, speaking to the trader as "you". Judge execution, not P&L.
In <analysis>: what was done to plan, what repeated, and each [Signals] item as symptom -> cause -> concept [KB:id] -> fix.
In <answer>: at most 2 bullets starting "Keep:" and at most 2 bullets starting "Fix:", then one line "Next: <one concrete thing for the next session>". Under 90 words in total.
The trader's own note is his view, not evidence: use it only where the facts agree.`;
export const RECAP_SHAPE: AnswerShape = {
  maxBullets: 4,
  maxWords: 100,
  nextPrefix: "Next:",
  blocks: ["Keep:", "Fix:", "Next:"],
};
