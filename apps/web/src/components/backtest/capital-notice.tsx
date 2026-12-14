"use client";

import type { ContractCode } from "@/lib/backtest";
import type { Affordability } from "@/lib/backtest-sizing";
import { fmtMoney } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Unaffordable = Extract<Affordability, { ok: false }>;

/** Shown at the top of the panel when the capital cannot fund one contract at the set leverage. */
export function CapitalNotice({
  contract,
  balance,
  leverage,
  info,
  disabled,
  onPickContract,
}: {
  contract: ContractCode;
  balance: number;
  leverage: number;
  info: Unaffordable;
  disabled: boolean;
  onPickContract: (code: ContractCode) => void;
}) {
  const money = (value: number) => fmtMoney(value).replace("+", "");
  const { micro } = info;
  return (
    <div role="alert" className="rounded-lg border border-loss/50 bg-loss/10 p-3 text-meta">
      <p className="font-semibold text-loss-text">Zu wenig Kapital für 1 {contract}</p>
      <p className="mt-1">
        Wert eines Kontrakts {money(info.unitValue)} &gt; Kapital × Hebel (
        {money(balance * leverage)}).
      </p>
      {micro?.fits && (
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          disabled={disabled}
          onClick={() => onPickContract(micro.code)}
        >
          {micro.code} wählen (Wert {money(micro.unitValue)})
        </Button>
      )}
      <p className="mt-2">
        Oder Kapital ≥ {info.neededCapital.toLocaleString("de-DE")} $ bzw. Hebel ≥{" "}
        {info.neededLeverage.toLocaleString("de-DE")}× einstellen.
      </p>
    </div>
  );
}
