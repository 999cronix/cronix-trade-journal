/**
 * The questions of the plan assistant (TEIL 5 c): R-01 to R-17 run on a plan draft plus the
 * trader's own context (rulebook, day state, news). At most three questions per run, the most
 * important first; every other hit is only a mark at its field. No model is involved, so the
 * same draft always gives the same questions.
 */
import type { AnswerField, PlanDraft } from "./plan-assist";
import { rangeCheck, whyHint } from "./plan-validator";
import { fmtPct, type Rulebook } from "./rulebook";

export const MAX_QUESTIONS = 3;

export interface AssistContext {
  rulebook: Pick<Rulebook, "maxRiskPct" | "learning" | "learningRiskPct" | "eqBand" | "eventDay">;
  /** Equity of the default account; null when the journal has no start balance. */
  equity: number | null;
  /** `session_routines.state_before` of today: green, yellow, red or "". */
  stateBefore: string;
  /** High-impact events of today, time in the journal's time zone. */
  events: { name: string; time: string }[];
}

export interface AssistQuestion {
  id: string;
  /** Where the short answer goes. "day" questions are only answered with "keep". */
  field: AnswerField;
  kind: "text" | "number" | "asset" | "direction" | "confirm";
  text: string;
  prio: number;
}

const OPEN = /\?|maybe|not sure|I think|perhaps/i;

const sideOk = (direction: "long" | "short", entry: number, price: number) =>
  direction === "long" ? price > entry : price < entry;

/** Risk in % of the account when the text or the app can say it. */
const riskPctOf = (p: PlanDraft, equity: number | null): number | null => {
  const r = p.risk?.value;
  if (!r) return null;
  if (r.unit === "pct") return r.amount;
  return equity && equity > 0 ? (r.amount / equity) * 100 : null;
};

/** Every rule that hits, most important first (priority, then number). */
export function evaluateRules(
  p: PlanDraft,
  ctx: AssistContext,
  acknowledged: string[] = [],
): { questions: AssistQuestion[]; marks: AssistQuestion[] } {
  const hits: AssistQuestion[] = [];
  const hit = (
    id: string,
    prio: number,
    field: AnswerField,
    kind: AssistQuestion["kind"],
    text: string,
  ) => hits.push({ id, prio, field, kind, text });
  const dir = p.direction?.value ?? null;
  const entry = p.entry?.value ?? null;
  const stop = p.stop?.value ?? null;
  const rb = ctx.rulebook;

  if (!p.asset)
    hit(
      "R-01",
      1,
      "asset",
      "asset",
      `Which asset is this plan for? Pick from your list${p.assetName ? `, or add ${p.assetName} as a new asset` : ""}.`,
    );
  if (!dir) hit("R-02", 1, "direction", "direction", "Long or short?");
  if (entry === null) hit("R-03", 1, "entry", "number", "Which entry price or zone?");
  if (stop === null) hit("R-04", 1, "stop", "number", "Where is your stop?");
  // the stop belongs on the other side of the entry than the target
  if (dir && entry !== null && stop !== null && (dir === "long" ? stop >= entry : stop <= entry))
    hit(
      "R-05",
      1,
      "stop",
      "number",
      `Your stop ${stop} is on the wrong side of the entry ${entry} for a ${dir}. Which price do you mean?`,
    );
  if (dir && entry !== null) {
    const wrong = p.targets.find((t) => !sideOk(dir, entry, t.value.price));
    if (wrong)
      hit(
        "R-06",
        2,
        "fixTarget",
        "number",
        `Target ${wrong.value.price} is on the wrong side of the entry for a ${dir}. Which price do you mean?`,
      );
  }
  const riskPct = riskPctOf(p, ctx.equity);
  const cap = rb.learning ? rb.learningRiskPct : rb.maxRiskPct;
  if (riskPct !== null && riskPct > cap)
    hit(
      "R-07",
      2,
      "day",
      "confirm",
      `Risk is ${fmtPct(riskPct)} of the account, your cap is ${fmtPct(cap)}. Reduce the size, or keep it and write why?`,
    );
  if (ctx.stateBefore === "red")
    hit(
      "R-08",
      2,
      "day",
      "confirm",
      "You marked today as 'Not fit'. Your own rule: stay out or reduce size. Continue with this plan?",
    );
  if (!p.thesis || whyHint(p.thesis.value) !== null)
    hit("R-09", 3, "thesis", "text", "Why this trade, in one sentence?");
  if (!p.invalidation)
    hit("R-10", 3, "invalidation", "text", "Where is the idea wrong? One price or one condition.");
  const event = ctx.events[0];
  if (event) {
    const size = rb.eventDay.sizeFactor === 0.5 ? "half size" : `${rb.eventDay.sizeFactor}x size`;
    hit(
      "R-11",
      4,
      "day",
      "confirm",
      `High-impact event today (${event.name}, ${event.time}). Your rule: ${size}${rb.eventDay.noAnnouncementCandle ? ", no trade on the announcement candle" : ""}. Continue?`,
    );
  }
  if (p.range && entry !== null) {
    const { high, low } = p.range.value;
    if (dir) {
      const check = rangeCheck({ direction: dir, entry, high, low, eqBand: rb.eqBand });
      const warn = check?.notes.find((n) => n.tone === "warn");
      const m = check && warn ? /Entry at (\d+)% of range \((.+)\)/.exec(check.label) : null;
      if (m)
        hit(
          "R-12",
          4,
          "day",
          "confirm",
          `Your entry sits at ${m[1]}% of your range (${m[2]}). Your rule says no new ${dir}s here. Keep it or change it?`,
        );
    }
    const pos = (entry - low) / (high - low);
    if (pos >= rb.eqBand[0] && pos <= rb.eqBand[1])
      hit(
        "R-13",
        4,
        "day",
        "confirm",
        "Your entry is in the middle of your range. Wait for a better location, or keep it?",
      );
  }
  if (p.targets.length === 0)
    hit("R-14", 5, "targets", "number", "Where is the first target? Give a price.");
  if (!p.scenarioAlt)
    hit(
      "R-15",
      5,
      "scenarioAlt",
      "text",
      "What happens if price does the opposite? Write the alternative scenario.",
    );
  for (const [field, f] of [
    ["thesis", p.thesis],
    ["trigger", p.trigger],
    ["context", p.context],
  ] as const) {
    const m = f && OPEN.exec(f.value);
    if (m) {
      hit("R-16", 5, field, "text", openQuestion(f.value, m.index));
      break;
    }
  }
  if (!hits.some((h) => h.id === "R-16")) {
    const m = OPEN.exec(p.source);
    if (m) hit("R-16", 5, "thesis", "text", openQuestion(p.source, m.index));
  }
  if (!p.trigger)
    hit(
      "R-17",
      5,
      "trigger",
      "text",
      "What must happen before you enter? Event, then confirmation.",
    );

  const sorted = hits
    .filter((h) => !acknowledged.includes(h.id))
    .sort((a, b) => a.prio - b.prio || a.id.localeCompare(b.id));
  return { questions: sorted.slice(0, MAX_QUESTIONS), marks: sorted.slice(MAX_QUESTIONS) };
}

/** The words around the open point, at most 60 characters. */
function openQuestion(text: string, at: number): string {
  const from = Math.max(0, text.lastIndexOf(" ", Math.max(0, at - 20)));
  const snippet = text.slice(from, from + 60).trim();
  const whole = text.trim().length <= 60 ? text.trim() : snippet;
  return `Your text still has an open question: '${whole}'. Can you decide it now, or write what decides it?`;
}
