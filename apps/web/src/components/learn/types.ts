import type { CurriculumUnit } from "@/lib/curriculum";
import type { ForwardJournal, LearnFocus, UnitStatus, WeekSummary } from "@/lib/learn";

export interface UnitView {
  unit: CurriculumUnit;
  status: UnitStatus;
  state: {
    teachBack: string;
    replayHits: number | null;
    replayTotal: number | null;
    /** Exercise index -> done */
    exercises: Record<string, boolean>;
  };
}

export interface DueCard {
  id: string;
  unitId: string;
  unitTitle: string;
  q: string;
  a: string;
  source: string;
  stage: number;
}

/** GET /api/workspace/learn */
export interface LearnView {
  today: string;
  blockWeekday: number;
  focus: LearnFocus;
  forwardJournal: ForwardJournal;
  unit: UnitView | null;
  due: { cards: DueCard[]; waiting: number };
  weekBlock: UnitView | null;
  weeks: (WeekSummary & {
    units: { id: string; title: string; kind: "micro" | "block"; status: UnitStatus }[];
  })[];
}

/** Sends one action to the learn resource; resolves true when it was saved. */
export type LearnAct = (body: Record<string, unknown>) => Promise<boolean>;
