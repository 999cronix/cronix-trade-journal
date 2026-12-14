import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  FastForward,
  type LucideIcon,
} from "lucide-react";
import type { PlanStatus } from "@/lib/trade-plan";

const ICON: Record<PlanStatus, LucideIcon> = {
  planned: CircleDashed,
  executed: CircleCheck,
  not_triggered: CircleSlash,
  missed: FastForward,
  cancelled: Ban,
};

/** Decorative icon next to the status word. */
export function StatusIcon({ status }: { status: PlanStatus }) {
  const Icon = ICON[status];
  return <Icon className="size-3.5 shrink-0" aria-hidden="true" />;
}
