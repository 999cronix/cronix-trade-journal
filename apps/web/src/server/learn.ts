import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { dayKeyOf } from "@cronix/journal-core";
import { db, learnProgress } from "@/db";
import { RequestError } from "./validation";
import { nowIso } from "./ids";
import { getSetting, getTimeZone, setSetting } from "./settings";
import { validateCurriculum, type Curriculum, type CurriculumUnit } from "@/lib/curriculum";
import {
  DEFAULT_BLOCK_WEEKDAY,
  TEACH_BACK_MAX,
  dueCards,
  emptyFocus,
  emptyForwardJournal,
  newCard,
  rateCard,
  replayCountError,
  todaysUnit,
  unitUnderstood,
  weekSummaries,
  type Answer,
  type CardState,
  type ForwardJournal,
  type GoalRange,
  type LearnFocus,
  type UnitState,
  type UnitStatus,
} from "@/lib/learn";

const BLOCK_WEEKDAY_KEY = "learn.blockWeekday";
// Private: read only by the Learn page, never by an AI prompt.
const FOCUS_KEY = "learn.focus";
const FORWARD_JOURNAL_KEY = "learn.forwardJournal";
const CANDIDATES = [
  join(process.cwd(), "knowledge", "curriculum.json"),
  join(process.cwd(), "apps", "web", "knowledge", "curriculum.json"),
  // Neutral sample shipped with the repository; your own file above takes precedence.
  join(process.cwd(), "knowledge", "curriculum.example.json"),
  join(process.cwd(), "apps", "web", "knowledge", "curriculum.example.json"),
];

let cached: { path: string; mtime: number; curriculum: Curriculum } | null = null;

/** knowledge/curriculum.json, read once and again when the file changes. */
export function loadCurriculum(): Curriculum {
  const path = CANDIDATES.find((p) => existsSync(p));
  if (!path) throw new Error("knowledge/curriculum.json is missing.");
  const mtime = statSync(path).mtimeMs;
  if (cached?.path !== path || cached.mtime !== mtime) {
    const result = validateCurriculum(JSON.parse(readFileSync(path, "utf8")));
    if (!result.ok) throw new Error(`curriculum.json is invalid: ${result.errors[0]}`);
    cached = { path, mtime, curriculum: result.curriculum };
  }
  return cached.curriculum;
}

const today = () => dayKeyOf(nowIso(), getTimeZone());
const blockWeekday = () => {
  const n = Number(getSetting(BLOCK_WEEKDAY_KEY));
  return getSetting(BLOCK_WEEKDAY_KEY) !== null && Number.isInteger(n) && n >= 0 && n <= 6
    ? n
    : DEFAULT_BLOCK_WEEKDAY;
};

type Row = typeof learnProgress.$inferSelect;

const rows = () => db.select().from(learnProgress).all();

const unitState = (r: Row | undefined): UnitState => ({
  status: ((r?.status as UnitStatus | undefined) ?? "open") satisfies UnitStatus,
  teachBack: r?.teachBack ?? "",
  replayHits: r?.replayHits ?? null,
  replayTotal: r?.replayTotal ?? null,
});

const cardState = (r: Row): CardState => ({
  id: r.itemId,
  status: r.status === "understood" ? "understood" : "scheduled",
  anchorDate: r.anchorDate ?? "",
  stage: r.stage,
  dueDate: r.dueDate,
  lastReviewDate: r.lastReviewDate,
  lastAnswer: (r.lastAnswer as Answer | null) ?? null,
  goodStreak: r.goodStreak,
});

const exercisesOf = (r: Row | undefined): Record<string, boolean> => {
  try {
    const parsed = JSON.parse(r?.exerciseJson ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => v === true)) as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
};

interface Snapshot {
  curriculum: Curriculum;
  units: Map<string, Row>;
  cards: Map<string, Row>;
}

/** Rows of units and cards that exist in the file; rows of unknown ids stay untouched and unseen. */
function snapshot(): Snapshot {
  const curriculum = loadCurriculum();
  const unitIds = new Set(curriculum.units.map((u) => u.id));
  const cardIds = new Set(curriculum.units.flatMap((u) => u.cards.map((c) => c.id)));
  const units = new Map<string, Row>();
  const cards = new Map<string, Row>();
  for (const r of rows()) {
    if (r.kind === "unit" && unitIds.has(r.itemId)) units.set(r.itemId, r);
    if (r.kind === "card" && cardIds.has(r.itemId)) cards.set(r.itemId, r);
  }
  return { curriculum, units, cards };
}

/** Moves units between done and understood after any change to their cards or block fields. */
function syncUnderstood(): void {
  const { curriculum, units, cards } = snapshot();
  const cardStates = new Map([...cards].map(([id, r]) => [id, cardState(r)]));
  for (const unit of curriculum.units) {
    const r = units.get(unit.id);
    if (!r || (r.status !== "done" && r.status !== "understood")) continue;
    const next = unitUnderstood(unit, curriculum, cardStates, unitState(r)) ? "understood" : "done";
    if (next !== r.status)
      db.update(learnProgress)
        .set({ status: next, updatedAt: nowIso() })
        .where(eq(learnProgress.id, r.id))
        .run();
  }
}

const unitPayload = (unit: CurriculumUnit, snap: Snapshot) => {
  const r = snap.units.get(unit.id);
  return {
    unit,
    status: unitState(r).status,
    state: {
      teachBack: r?.teachBack ?? "",
      replayHits: r?.replayHits ?? null,
      replayTotal: r?.replayTotal ?? null,
      exercises: exercisesOf(r),
    },
  };
};

// ---------- WB-38 / WB-39: validation of the two private JSON settings ----------

const invalid = (): never => {
  throw new RequestError("Could not save: a field is missing, too long or not valid.");
};
const obj = (v: unknown) =>
  typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : invalid();
const str = (v: unknown, max = 2000) => (typeof v === "string" && v.length <= max ? v : invalid());
const named = (v: unknown) => (str(v, 200).trim() ? (v as string) : invalid());
const int = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : invalid();
const list = (v: unknown) => (Array.isArray(v) && v.length <= 100 ? v : invalid());
const date = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
    ? v
    : invalid();

function parseFocus(raw: unknown): LearnFocus {
  const f = obj(raw);
  const c = f.activeConcept === null ? null : obj(f.activeConcept);
  return {
    activeConcept: c && {
      title: named(c.title),
      startedOn: date(c.startedOn),
      days: int(c.days, 1, 365),
      note: str(c.note),
    },
    items: list(f.items).map((raw) => {
      const i = obj(raw);
      const totalParts = int(i.totalParts, 0, 10_000);
      return {
        id: named(i.id),
        kind: i.kind === "book" || i.kind === "series" ? i.kind : invalid(),
        title: named(i.title),
        doneParts: int(i.doneParts, 0, totalParts),
        totalParts,
        takeaway: str(i.takeaway),
      };
    }),
  };
}

function parseRange(raw: unknown): GoalRange {
  const r = obj(raw);
  return {
    economic: str(r.economic),
    things: list(r.things).map((raw) => {
      const t = obj(raw);
      return {
        id: named(t.id),
        text: str(t.text, 300),
        crossedOffAt: t.crossedOffAt === null ? null : date(t.crossedOffAt),
      };
    }),
    become: str(r.become),
  };
}

function parseForwardJournal(raw: unknown): ForwardJournal {
  const j = obj(raw);
  const reasons = obj(j.reasons);
  return {
    reasons: {
      personal: str(reasons.personal),
      forOthers: str(reasons.forOthers),
      honestSmall: str(reasons.honestSmall),
    },
    enoughNumber: str(j.enoughNumber, 100),
    enoughPurpose: str(j.enoughPurpose),
    shortRange: parseRange(j.shortRange),
    longRange: parseRange(j.longRange),
    lastReviewedOn: j.lastReviewedOn === null ? null : date(j.lastReviewedOn),
  };
}

/** The stored value, or the empty one when nothing (or something unreadable) is stored. */
function stored<T>(key: string, parse: (raw: unknown) => T, empty: () => T): T {
  try {
    return parse(JSON.parse(getSetting(key) ?? "null"));
  } catch {
    return empty();
  }
}

/** Everything the Learn page shows: today's unit, due cards, this week's block, week list. */
export function learnView() {
  const snap = snapshot();
  const { curriculum } = snap;
  const day = today();
  const weekday = blockWeekday();
  const states = Object.fromEntries(
    curriculum.units.map((u) => [u.id, unitState(snap.units.get(u.id))]),
  );
  const current = todaysUnit(curriculum, states, day, weekday);

  const cardOwner = new Map(
    curriculum.units.flatMap((u) => u.cards.map((c) => [c.id, { unit: u, card: c }] as const)),
  );
  const { shown, waiting } = dueCards([...snap.cards.values()].map(cardState), day);
  const due = {
    cards: shown.map((c) => {
      const owner = cardOwner.get(c.id)!;
      return {
        id: c.id,
        unitId: owner.unit.id,
        unitTitle: owner.unit.title,
        q: owner.card.q,
        a: owner.card.a,
        source: owner.card.source,
        stage: c.stage,
      };
    }),
    waiting,
  };

  const weekId = current?.week ?? curriculum.weeks.at(-1)?.id;
  const block = curriculum.units.find((u) => u.kind === "block" && u.week === weekId);
  const summaries = weekSummaries(curriculum, states);
  return {
    today: day,
    blockWeekday: weekday,
    focus: stored(FOCUS_KEY, parseFocus, emptyFocus),
    forwardJournal: stored(FORWARD_JOURNAL_KEY, parseForwardJournal, emptyForwardJournal),
    unit: current ? unitPayload(current, snap) : null,
    due,
    weekBlock: block ? unitPayload(block, snap) : null,
    weeks: summaries.map((w) => ({
      ...w,
      units: curriculum.units
        .filter((u) => u.week === w.id)
        .map((u) => ({ id: u.id, title: u.title, kind: u.kind, status: states[u.id]!.status })),
    })),
  };
}

type Body = Record<string, unknown>;
const bad = (message: string): never => {
  throw new RequestError(message);
};

function findUnit(curriculum: Curriculum, id: unknown): CurriculumUnit {
  const unit = typeof id === "string" ? curriculum.units.find((u) => u.id === id) : undefined;
  return unit ?? bad("Unknown unit.");
}

function upsertUnit(unitId: string, values: Partial<Row>): void {
  const now = nowIso();
  const id = `unit:${unitId}`;
  const exists = db.select().from(learnProgress).where(eq(learnProgress.id, id)).get();
  if (exists)
    db.update(learnProgress)
      .set({ ...values, updatedAt: now })
      .where(eq(learnProgress.id, id))
      .run();
  else
    db.insert(learnProgress)
      .values({ id, kind: "unit", itemId: unitId, ...values, updatedAt: now })
      .run();
}

const optionalCount = (value: unknown): number | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === "number" ? value : bad("Use whole numbers for the replay count.");
};

/** One POST of the Learn page: done, skip, rate, save or blockDay. */
export function learnAction(body: Body): { saved: true } {
  const { curriculum, units: unitRows } = snapshot();
  const day = today();
  const action = body.action;

  if (action === "blockDay") {
    const n = body.day;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 6)
      bad("Choose a weekday from 0 to 6.");
    setSetting(BLOCK_WEEKDAY_KEY, String(n));
    return { saved: true };
  }

  if (action === "focus") {
    setSetting(FOCUS_KEY, JSON.stringify(parseFocus(body.focus)));
    return { saved: true };
  }

  if (action === "forwardJournal") {
    setSetting(FORWARD_JOURNAL_KEY, JSON.stringify(parseForwardJournal(body.journal)));
    return { saved: true };
  }

  if (action === "done" || action === "skip") {
    const unit = findUnit(curriculum, body.unitId);
    const current = unitRows.get(unit.id);
    const status = unitState(current).status;
    if (status !== "open") bad("This unit is already marked.");
    db.transaction(() => {
      if (action === "skip") upsertUnit(unit.id, { status: "skipped" });
      else {
        upsertUnit(unit.id, { status: "done", doneAt: day, anchorDate: day });
        for (const card of unit.cards) {
          const s = newCard(card.id, day);
          db.insert(learnProgress)
            .values({
              id: `card:${card.id}`,
              kind: "card",
              itemId: card.id,
              status: s.status,
              anchorDate: s.anchorDate,
              stage: s.stage,
              dueDate: s.dueDate,
              updatedAt: nowIso(),
            })
            .onConflictDoNothing()
            .run();
        }
      }
    });
    syncUnderstood();
    return { saved: true };
  }

  if (action === "rate") {
    const answer = body.answer;
    if (answer !== "knew" && answer !== "partly" && answer !== "no")
      bad("Rate with Knew it, Partly or No.");
    const id = typeof body.cardId === "string" ? `card:${body.cardId}` : "";
    const r = db
      .select()
      .from(learnProgress)
      .where(and(eq(learnProgress.id, id), eq(learnProgress.kind, "card")))
      .get();
    if (!r || !curriculum.units.some((u) => u.cards.some((c) => c.id === r.itemId)))
      bad("Unknown card.");
    if (r!.dueDate === null || r!.dueDate > day) bad("This card is not due.");
    const next = rateCard(cardState(r!), answer as Answer, day);
    db.update(learnProgress)
      .set({
        status: next.status,
        anchorDate: next.anchorDate,
        stage: next.stage,
        dueDate: next.dueDate,
        lastReviewDate: next.lastReviewDate,
        lastAnswer: next.lastAnswer,
        goodStreak: next.goodStreak,
        updatedAt: nowIso(),
      })
      .where(eq(learnProgress.id, id))
      .run();
    syncUnderstood();
    return { saved: true };
  }

  if (action === "save") {
    const unit = findUnit(curriculum, body.unitId);
    const values: Partial<Row> = {};
    if (body.teachBack !== undefined) {
      if (typeof body.teachBack !== "string" || body.teachBack.length > TEACH_BACK_MAX)
        bad(`Teach-back can be up to ${TEACH_BACK_MAX} characters.`);
      values.teachBack = body.teachBack as string;
    }
    const hits = optionalCount(body.replayHits);
    const total = optionalCount(body.replayTotal);
    if (hits !== undefined || total !== undefined) {
      const current = unitRows.get(unit.id);
      const nextHits = hits === undefined ? (current?.replayHits ?? null) : hits;
      const nextTotal = total === undefined ? (current?.replayTotal ?? null) : total;
      for (const n of [nextHits, nextTotal])
        if (n !== null && (!Number.isInteger(n) || n < 0)) bad("Use whole numbers, zero or more.");
      if (nextHits !== null && nextTotal !== null) {
        const problem = replayCountError(nextHits, nextTotal);
        if (problem) bad(problem);
      }
      values.replayHits = nextHits;
      values.replayTotal = nextTotal;
    }
    if (body.exercises !== undefined) {
      const given = body.exercises;
      if (typeof given !== "object" || given === null || Array.isArray(given))
        bad("Invalid exercises.");
      const done: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
        const index = Number(key);
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= unit.exercises.length ||
          typeof value !== "boolean"
        )
          bad("Unknown exercise.");
        if (value) done[String(index)] = true;
      }
      values.exerciseJson = JSON.stringify(done);
    }
    upsertUnit(unit.id, values);
    syncUnderstood();
    return { saved: true };
  }

  return bad("Unknown action.");
}
