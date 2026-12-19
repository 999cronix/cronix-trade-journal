"use client";

import { useCallback } from "react";
import { usePrivacy } from "@/components/privacy";
import { fmtMoney } from "./utils";
import { MONEY_MASK, redactMoney } from "./money-mask";

/** `fmtMoney` that returns the mask in privacy mode, so no amount reaches the DOM. */
export function useMoney() {
  const hidden = usePrivacy();
  return useCallback(
    (value: number, currency?: string) => (hidden ? MONEY_MASK : fmtMoney(value, currency)),
    [hidden],
  );
}

/** For text the app did not format itself. */
export function useRedact() {
  const hidden = usePrivacy();
  return useCallback((text: string) => (hidden ? redactMoney(text) : text), [hidden]);
}
