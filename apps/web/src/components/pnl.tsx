import { cn, fmtMoney, pnlClass } from "@/lib/utils";
import { MonetaryValue, usePrivacy } from "./privacy";

/** Signed P&L text — the sign carries polarity; color only reinforces it. */
export function Pnl({
  value,
  className,
  currency = "USD",
}: {
  value: number;
  className?: string;
  currency?: string;
}) {
  const hidden = usePrivacy();
  return (
    <span className={cn("tnum", !hidden && pnlClass(value), className)}>
      <MonetaryValue>{fmtMoney(value, currency)}</MonetaryValue>
    </span>
  );
}
