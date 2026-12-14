import type { PlanStatus, Scenario } from "@/lib/trade-plan";
import type { Horizon } from "@/lib/outlook-assets";
import type { PlanStep, PlanTarget } from "@/lib/plan-lists";
import type { AddCheckEntry } from "@/lib/trade-gates";
import type { Confluence, PlanLevel, Reactions } from "@/lib/plan-validator";

export interface TradePlan {
  id: string;
  symbol: string;
  direction: "long" | "short";
  status: PlanStatus;
  accountId: string | null;
  playbookId: string | null;
  plannedAt: string;
  timeframe: string;
  entry: number | null;
  stop: number | null;
  target: number | null;
  size: number | null;
  riskAmount: number | null;
  thesis: string;
  /** The confluences as plain labels; `confluenceItems` is what the editor works on. */
  confluences: string[];
  confluenceItems: Confluence[];
  scenarios: Scenario[];
  invalidation: string;
  management: string;
  emotion: string;
  marketPhase: string;
  checked: string[];
  tradeKey: string | null;
  followedPlan: boolean | null;
  review: string;
  title: string;
  horizon: Horizon;
  setupType: string;
  indicators: string;
  targets: PlanTarget[];
  steps: PlanStep[];
  mind: Record<string, string>;
  mindSkip: string;
  /** WB-17: one entry per check before an add or a partial. */
  addChecks: AddCheckEntry[];
  outcomeReason: string;
  /** Why the plan may exceed the rulebook risk cap; any text lifts the Execute lock. */
  riskOverride: string;
  /** WB-07: context (one point per line), the trigger and what happened afterwards. */
  context: string;
  trigger: string;
  whatHappened: string;
  /** WB-08 */
  rangeHigh: number | null;
  rangeLow: number | null;
  rangeTf: string;
  /** WB-10 */
  levels: PlanLevel[];
  /** WB-12 / B-102 */
  reactions: Reactions;
  /** WB-13 */
  orderType: string;
  activation: string;
  alertsSet: boolean;
  /** WB-14 */
  cvdRead: string;
  /** Set when the plan is finished (the read-only execution view). */
  readyAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanListItem extends TradePlan {
  cover: string | null;
  tradePnl: number | null;
}

export interface LinkableTrade {
  key: string;
  symbol: string;
  direction: "long" | "short";
  status: string;
  openedAt: string;
  avgEntry: number;
  avgExit: number | null;
  quantity: number;
  netPnl: number;
  stopLoss: number | null;
}

export interface Playbook {
  id: string;
  name: string;
  rules: string[];
  /** The one setup pinned for the 12-week focus (B-102). */
  isFocusSetup?: boolean;
}
