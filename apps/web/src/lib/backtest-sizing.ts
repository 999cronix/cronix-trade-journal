// Can the session's capital and leverage fund one step of the chosen contract? Used to warn early,
// before the ticket is filled in, and to offer the micro contract of the same index as the fix.

import { CONTRACTS, contractsForLeverage, type ContractCode } from "@/lib/backtest";

/** The micro contract that trades the same index as the E-mini. */
export const MICRO_OF: Partial<Record<ContractCode, "MNQ" | "MES">> = { NQ: "MNQ", ES: "MES" };

export type Affordability =
  | { ok: true }
  | {
      ok: false;
      /** price × point value × step of the chosen contract */
      unitValue: number;
      /** capital that would fund one step at the current leverage */
      neededCapital: number;
      /** leverage that would fund one step with the current capital */
      neededLeverage: number;
      micro: { code: "MNQ" | "MES"; unitValue: number; fits: boolean } | null;
    };

/**
 * `ok: true` when one step is affordable, or when the price, capital or leverage is unknown (not
 * loaded yet, empty field): such a state cannot be judged and must not show a false warning.
 */
export function affordability(
  contract: ContractCode,
  balance: number,
  leverage: number,
  price: number,
): Affordability {
  if (!(price > 0) || !(balance > 0) || !(leverage > 0)) return { ok: true };
  const spec = CONTRACTS[contract];
  if (contractsForLeverage(balance, leverage, price, spec.pointValue, spec.step) >= spec.step)
    return { ok: true };
  const unitValue = price * spec.pointValue * spec.step;
  const microCode = MICRO_OF[contract];
  let micro: Extract<Affordability, { ok: false }>["micro"] = null;
  if (microCode) {
    const m = CONTRACTS[microCode];
    micro = {
      code: microCode,
      unitValue: price * m.pointValue * m.step,
      fits: contractsForLeverage(balance, leverage, price, m.pointValue, m.step) >= m.step,
    };
  }
  return {
    ok: false,
    unitValue,
    neededCapital: Math.ceil(unitValue / leverage),
    neededLeverage: Math.ceil(unitValue / balance),
    micro,
  };
}
