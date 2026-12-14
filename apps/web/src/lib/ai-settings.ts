/** Providers that authenticate with an API key stored in the journal. */
export const AI_KEY_PROVIDERS = ["anthropic", "openai"] as const;
export type AiKeyProvider = (typeof AI_KEY_PROVIDERS)[number];

/**
 * "claude-code" runs the local `claude` CLI in the terminal: no API key, uses your Claude login.
 * "ollama" runs a model on this computer. Both cost nothing extra; the key providers bill per call.
 */
export const AI_PROVIDERS = ["claude-code", "ollama", ...AI_KEY_PROVIDERS] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_DEFAULT_MODELS: Record<AiProvider, string> = {
  "claude-code": "sonnet",
  ollama: "llama3.1",
  anthropic: "claude-opus-5",
  openai: "gpt-4.1-mini",
};

export const AI_PROVIDER_NAMES: Record<AiProvider, string> = {
  "claude-code": "Claude Code (terminal)",
  ollama: "Ollama (local)",
  anthropic: "Anthropic",
  openai: "OpenAI",
};

/** Providers that bill per call; never chosen automatically, marked "Paid API" in Settings. */
export const isPaidProvider = (provider: AiProvider): provider is AiKeyProvider =>
  (AI_KEY_PROVIDERS as readonly string[]).includes(provider);

/** The HTTP status an AI failure carries (413 prompt too big, 429 busy or limit), if any. */
export const aiErrorStatus = (error: unknown): 413 | 429 | null => {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 413 || status === 429 ? status : null;
};

export interface AiConnection {
  configured: boolean;
  source: "environment" | "saved" | null;
  model: string;
}

export interface AiSettingsPayload {
  aiProvider: AiProvider;
  aiConfigured: boolean;
  aiModel: string;
  aiConnections: Record<AiProvider, AiConnection>;
  /** AI runs started today (answers served from the cache are not counted) */
  aiUsageToday: number;
}

export const isAiProvider = (value: unknown): value is AiProvider =>
  typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);
