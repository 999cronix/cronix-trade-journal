"use client";

import { useApi } from "./use-api";
import type { RulebookPayload } from "./rulebook";

/** The rulebook and what it says right now (equity, drawdown, open risk, windows). */
export const useRulebook = (accountId?: string | null) =>
  useApi<RulebookPayload>(
    `/api/rulebook${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ""}`,
  );
