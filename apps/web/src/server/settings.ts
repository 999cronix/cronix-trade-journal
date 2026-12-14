import { eq } from "drizzle-orm";
import { accounts, db, settings } from "@/db";
import { aiRunsToday } from "./ai-cache";
import { decryptJson, encryptJson } from "./crypto";
import { EMPTY_DEFAULTS, type JournalDefaults } from "@/lib/journal-defaults";
import {
  AI_DEFAULT_MODELS,
  isAiProvider,
  isPaidProvider,
  type AiKeyProvider,
  type AiProvider,
  type AiSettingsPayload,
} from "@/lib/ai-settings";

export const getJournalDefaults = (): JournalDefaults => {
  try {
    return { ...EMPTY_DEFAULTS, ...JSON.parse(getSetting("journalDefaults") ?? "{}") };
  } catch {
    return EMPTY_DEFAULTS;
  }
};

export const getSetting = (key: string): string | null =>
  db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;

export const setSetting = (key: string, value: string): void => {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
};

export const deleteSetting = (key: string): void => {
  db.delete(settings).where(eq(settings.key, key)).run();
};

/** Opt-out for the two internet lookups (crypto prices, economic calendar); off by default. */
export const externalMarketFetchDisabled = (): boolean =>
  getSetting("disableExternalMarketFetch") === "true";

/** Journal display timezone (IANA), default UTC. */
export const getTimeZone = (): string => getSetting("timeZone") ?? "UTC";

/** Preserve the legacy parsing default until a separate import zone is saved. */
export const getImportTimeZone = (): string => getSetting("importTimeZone") ?? getTimeZone();

/**
 * The account the journal opens on. Saved "" means "All accounts". Unsaved, a journal with exactly
 * one active real account opens on it; with several it stays on "All accounts".
 */
export const getDefaultAccountId = (): string | null => {
  const active = db
    .select({ id: accounts.id, broker: accounts.broker, archivedAt: accounts.archivedAt })
    .from(accounts)
    .all()
    .filter((account) => !account.archivedAt && account.broker !== "demo");
  const saved = getSetting("defaultAccountId");
  if (saved !== null) return active.some((account) => account.id === saved) ? saved : null;
  return active.length === 1 ? active[0]!.id : null;
};

/** Per-symbol contract multipliers for futures/options P&L. */
export const getMultipliers = (): Record<string, number> => {
  const raw = getSetting("multipliers");
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
};

export const aiKeyEnvironment = (provider: AiProvider): string | null =>
  !isPaidProvider(provider)
    ? null
    : (provider === "openai"
        ? process.env.OPENAI_API_KEY
        : process.env.ANTHROPIC_API_KEY
      )?.trim() || null;

/** Provider keys are stored separately and encrypted like broker credentials. */
export const getAiKey = (provider: AiProvider): string | null => {
  if (!isPaidProvider(provider)) return null;
  const environment = aiKeyEnvironment(provider);
  if (environment) return environment;
  const envelope = getSetting(`${provider}KeyEnc`);
  if (!envelope) return null;
  try {
    const key = decryptJson<unknown>(envelope);
    return typeof key === "string" ? key.trim() || null : null;
  } catch {
    return null;
  }
};

export const setAiKey = (provider: AiKeyProvider, key: string | null): void => {
  if (key === null) deleteSetting(`${provider}KeyEnc`);
  else setSetting(`${provider}KeyEnc`, encryptJson(key.trim()));
};

export const getAnthropicKey = (): string | null => getAiKey("anthropic");
export const setAnthropicKey = (key: string | null): void => setAiKey("anthropic", key);

export const getAiProvider = (): AiProvider => {
  const selected = getSetting("aiProvider");
  // A paid provider only runs when it was chosen in Settings. A key in the environment or in the
  // journal never switches it on: the default is the local Claude Code terminal, which costs 0 EUR.
  return isAiProvider(selected) ? selected : "claude-code";
};

export const aiModelSetting = (provider: AiProvider): string =>
  provider === "anthropic"
    ? "aiModel"
    : provider === "openai"
      ? "openaiModel"
      : provider === "ollama"
        ? "ollamaModel"
        : "claudeCodeModel";

export const getAiModel = (provider: AiProvider): string =>
  getSetting(aiModelSetting(provider))?.trim() || AI_DEFAULT_MODELS[provider];

export const getAiSettings = (): AiSettingsPayload => {
  const aiProvider = getAiProvider();
  const connection = (provider: AiProvider) => ({
    configured: !isPaidProvider(provider) || Boolean(getAiKey(provider)),
    source: aiKeyEnvironment(provider)
      ? ("environment" as const)
      : getAiKey(provider)
        ? ("saved" as const)
        : null,
    model: getAiModel(provider),
  });
  const aiConnections = {
    "claude-code": connection("claude-code"),
    ollama: connection("ollama"),
    anthropic: connection("anthropic"),
    openai: connection("openai"),
  };
  return {
    aiProvider,
    aiConfigured: aiConnections[aiProvider].configured,
    aiModel: aiConnections[aiProvider].model,
    aiConnections,
    aiUsageToday: aiRunsToday(),
  };
};
