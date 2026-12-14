import { eq } from "drizzle-orm";
import { db, accounts } from "@/db";
import { rebuildAccount } from "@/server/rebuild";
import { handler, ok, requireValue } from "@/server/api";
import { readJsonBody } from "@/server/validation";
import {
  getMultipliers,
  getTimeZone,
  getImportTimeZone,
  aiKeyEnvironment,
  aiModelSetting,
  getAiProvider,
  getAiSettings,
  getDefaultAccountId,
  getSetting,
  externalMarketFetchDisabled,
  setAiKey,
  setSetting,
} from "@/server/settings";
import { FIB_LEVEL_CHOICES, FIB_SETTING_KEY, parseFibLevels } from "@/lib/backtest-practice";
import {
  AI_KEY_PROVIDERS,
  AI_PROVIDER_NAMES,
  isAiProvider,
  type AiProvider,
} from "@/lib/ai-settings";
import { isTimeZone } from "@/lib/timezone";

export const GET = handler(() =>
  ok({
    timeZone: getTimeZone(),
    importTimeZone: getImportTimeZone(),
    multipliers: getMultipliers(),
    defaultAccountId: getDefaultAccountId(),
    disableExternalMarketFetch: externalMarketFetchDisabled(),
    backtestFibLevels: parseFibLevels(getSetting(FIB_SETTING_KEY)),
    ...getAiSettings(),
  }),
);

interface SettingsBody {
  timeZone?: string;
  importTimeZone?: string;
  multipliers?: Record<string, number>;
  /** Account the journal opens on; "" = All accounts. */
  defaultAccountId?: string;
  /** Set to a key string to store (encrypted), or null to clear. Absent = unchanged. */
  anthropicKey?: string | null;
  openaiKey?: string | null;
  aiProvider?: AiProvider;
  aiModel?: string;
  /** Keep trading symbols on this machine: no price or calendar lookups on the internet. */
  disableExternalMarketFetch?: boolean;
  /** Fib levels shown in the backtester (subset of the offered levels; 0 and 1 always stay). */
  backtestFibLevels?: number[];
}

export const PATCH = handler(async (request: Request) => {
  const body = (await readJsonBody(request)) as SettingsBody;
  if (body.disableExternalMarketFetch !== undefined)
    requireValue(typeof body.disableExternalMarketFetch === "boolean", "Enter true or false.");
  if (body.backtestFibLevels !== undefined)
    requireValue(
      Array.isArray(body.backtestFibLevels) &&
        body.backtestFibLevels.every((v) => FIB_LEVEL_CHOICES.includes(v)),
      "Choose fib levels from the offered list.",
    );
  if (body.aiProvider !== undefined)
    requireValue(isAiProvider(body.aiProvider), "Choose a valid AI provider.");
  if (body.aiModel !== undefined)
    requireValue(
      typeof body.aiModel === "string" &&
        /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(body.aiModel.trim()),
      "Enter a valid model ID.",
    );
  for (const id of AI_KEY_PROVIDERS) {
    const key = body[`${id}Key`];
    if (key === undefined) continue;
    requireValue(
      key === null ||
        (typeof key === "string" &&
          key.trim().length > 0 &&
          key.length <= 4096 &&
          !/\s/.test(key.trim())),
      `Enter a valid ${AI_PROVIDER_NAMES[id]} API key.`,
    );
    requireValue(
      !aiKeyEnvironment(id),
      `${AI_PROVIDER_NAMES[id]} uses an environment key. Update or remove it on the server.`,
    );
  }
  for (const key of ["timeZone", "importTimeZone"] as const)
    if (body[key] !== undefined)
      requireValue(
        isTimeZone(body[key]),
        `Enter a valid IANA ${key === "timeZone" ? "display" : "import"} timezone.`,
      );
  if (body.multipliers !== undefined)
    requireValue(
      body.multipliers &&
        typeof body.multipliers === "object" &&
        Object.values(body.multipliers).every(
          (n) => typeof n === "number" && Number.isFinite(n) && n > 0,
        ),
      "Contract multipliers must be positive numbers.",
    );
  if (body.defaultAccountId !== undefined)
    requireValue(
      body.defaultAccountId === "" ||
        (typeof body.defaultAccountId === "string" &&
          db
            .select({ id: accounts.id })
            .from(accounts)
            .where(eq(accounts.id, body.defaultAccountId))
            .get()),
      "Choose an existing account.",
    );
  db.transaction(() => {
    if (body.defaultAccountId !== undefined) setSetting("defaultAccountId", body.defaultAccountId);
    // A display-only change must not silently alter the legacy import default.
    if (body.timeZone !== undefined || body.importTimeZone !== undefined)
      setSetting("importTimeZone", body.importTimeZone ?? getImportTimeZone());
    if (body.timeZone !== undefined) setSetting("timeZone", body.timeZone);
    if (body.disableExternalMarketFetch !== undefined)
      setSetting("disableExternalMarketFetch", String(body.disableExternalMarketFetch));
    if (body.backtestFibLevels !== undefined)
      setSetting(FIB_SETTING_KEY, JSON.stringify(parseFibLevels(body.backtestFibLevels)));
  });
  if (body.multipliers !== undefined)
    db.transaction(() => {
      setSetting("multipliers", JSON.stringify(body.multipliers));
      for (const account of db.select({ id: accounts.id }).from(accounts).all())
        rebuildAccount(account.id);
    });
  db.transaction(() => {
    for (const id of AI_KEY_PROVIDERS) {
      const key = body[`${id}Key`];
      if (key !== undefined) setAiKey(id, key);
    }
    if (body.aiProvider !== undefined) setSetting("aiProvider", body.aiProvider);
    // Resolve after keys are stored so a legacy key-only save still targets its own provider.
    if (body.aiModel !== undefined)
      setSetting(aiModelSetting(body.aiProvider ?? getAiProvider()), body.aiModel.trim());
  });
  return ok({ saved: true });
});
