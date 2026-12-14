import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, RetryError, generateText } from "ai";
import {
  spawn,
  type ChildProcessByStdio,
  type SpawnOptionsWithStdioTuple,
  type StdioNull,
  type StdioPipe,
} from "node:child_process";
import { tmpdir } from "node:os";
import type { Readable, Writable } from "node:stream";
import { getAiKey, getAiModel, getAiProvider } from "./settings";
import { AI_PROVIDER_NAMES } from "@/lib/ai-settings";
import { recordAiRun } from "./ai-cache";
import { runOllama } from "./ai-ollama";

/**
 * BYO-key AI. Self-hosted means YOUR key on YOUR box: the key is read from the
 * encrypted settings store (or the selected provider's environment variable).
 * Requests go straight from this server to the selected provider.
 */
export const aiConfigured = (): boolean => {
  const provider = getAiProvider();
  return provider === "claude-code" || provider === "ollama" || getAiKey(provider) !== null;
};

export const SYSTEM = `You are the reflection layer of a trader's journal.
You see only the trader's own recorded data — trades, stats, and notes. Ground every
statement in those numbers; never invent trades, prices, or market context you weren't given.
Be direct and specific like a good trading coach: name the behavior, cite the numbers,
say what to keep and what to fix. No platitudes, no disclaimers about trading being risky —
the trader knows. Keep it tight.`;

/** An AI failure with a fixed, safe text; `status` is set where a route should answer 413 or 429. */
export class AiError extends Error {
  constructor(
    message: string,
    readonly status?: 413 | 429,
  ) {
    super(message);
    this.name = "AiError";
  }
}

// a CLI that hangs is killed after this; there is no second attempt
const CLAUDE_TIMEOUT_MS = 180_000;
/** Hard ceiling for what leaves this server in one prompt (characters). */
export const MAX_PROMPT_CHARS = 60_000;

/** Only these variables reach the CLI: no API keys, no journal password. */
const childEnvironment = (): NodeJS.ProcessEnv => {
  const env: Record<string, string> = {
    DISABLE_TELEMETRY: "1",
    DISABLE_ERROR_REPORTING: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
  for (const name of ["PATH", "HOME", "LANG", "TMPDIR", "USER"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  // NODE_ENV is deliberately absent: only the allowlist above is passed on
  return env as NodeJS.ProcessEnv;
};

/** Never relay what the CLI printed: known causes get a fixed text, the rest a generic one. */
const cliFailure = (out: string): AiError => {
  if (/(session|weekly|usage|rate) limit|limit reached|\b429\b/i.test(out)) {
    const reset = /resets?\s+(?:at\s+)?([\w:()/ ,.-]{1,40})/i.exec(out)?.[1]?.trim();
    return new AiError(
      `Claude Code limit reached${reset ? ` (resets ${reset})` : ""}. Try again later.`,
      429,
    );
  }
  if (/log ?in|logged in|authenticat|unauthori[sz]ed|\b401\b/i.test(out))
    return new AiError("Claude Code is not logged in. Run `claude` once in a terminal and log in.");
  return new AiError("Claude Code failed. Run `claude` once in a terminal to see why.");
};

// one CLI process at a time: the next caller is told so at once instead of piling up processes
let activeAiProcess = false;

/**
 * Runs the local `claude` CLI (Claude Code) in print mode: no API key, uses the machine's
 * Claude login. Tools, MCP servers, skills and settings are disabled so it can only answer text.
 * The prompt goes through stdin, never through a shell.
 */
const runClaudeCode = (
  prompt: string,
  model: string,
  system: string,
  signal?: AbortSignal,
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AiError("AI request cancelled."));
    if (activeAiProcess)
      return reject(
        new AiError("The AI function is already running. Try again when it has finished.", 429),
      );
    try {
      recordAiRun();
    } catch {
      return reject(new AiError("The AI run could not be started. Try again."));
    }
    activeAiProcess = true;
    const spawnOptions: SpawnOptionsWithStdioTuple<StdioPipe, StdioPipe, StdioNull> = {
      cwd: tmpdir(),
      env: childEnvironment(),
      stdio: ["pipe", "pipe", "ignore"],
    };
    let child: ChildProcessByStdio<Writable, Readable, null>;
    try {
      child = spawn(
        process.env.CLAUDE_BIN?.trim() || "claude",
        [
          "-p",
          "--safe-mode",
          "--model",
          model,
          "--system-prompt",
          system,
          "--tools",
          "",
          "--disable-slash-commands",
          "--strict-mcp-config",
          "--setting-sources",
          "",
          "--no-session-persistence",
          "--output-format",
          "text",
        ],
        spawnOptions,
      );
    } catch {
      // a start that fails at once must not leave the gate closed
      activeAiProcess = false;
      return reject(new AiError("Claude Code could not be started."));
    }
    let out = "";
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      activeAiProcess = false;
      settle();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, CLAUDE_TIMEOUT_MS);
    const onAbort = () => {
      cancelled = true;
      child.kill("SIGKILL");
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.stdin.on("error", () => {});
    child.on("error", (error: NodeJS.ErrnoException) =>
      finish(() =>
        reject(
          new AiError(
            error.code === "ENOENT"
              ? "Claude Code was not found. Install it and log in, or set CLAUDE_BIN to its path."
              : "Claude Code could not be started.",
          ),
        ),
      ),
    );
    child.on("close", (code) =>
      finish(() => {
        if (cancelled) reject(new AiError("AI request cancelled."));
        else if (timedOut)
          reject(
            new AiError(
              `Claude Code timed out after ${CLAUDE_TIMEOUT_MS / 1000} seconds. Try again later.`,
            ),
          );
        else if (code === 0 && out.trim()) resolve(out.trim());
        else if (out.trim()) reject(cliFailure(out));
        else
          reject(
            new AiError(
              "Claude Code returned no answer. Check that you are logged in (run `claude` once in a terminal).",
            ),
          );
      }),
    );
    child.stdin.end(prompt);
  });

export const runAi = async (
  prompt: string,
  maxOutputTokens = 1200,
  system = SYSTEM,
  options: { signal?: AbortSignal; format?: object } = {},
): Promise<string> => {
  if (prompt.length > MAX_PROMPT_CHARS)
    throw new AiError(
      `The request is too large for the AI (${prompt.length} of ${MAX_PROMPT_CHARS} characters). Narrow the filters.`,
      413,
    );
  const provider = getAiProvider();
  if (provider === "claude-code")
    return runClaudeCode(prompt, getAiModel(provider), system, options.signal);
  if (provider === "ollama") {
    recordAiRun();
    return runOllama({
      prompt,
      system,
      model: getAiModel(provider),
      signal: options.signal,
      format: options.format,
    });
  }
  const apiKey = getAiKey(provider);
  if (!apiKey) {
    throw new Error(
      `AI is not configured — add your ${AI_PROVIDER_NAMES[provider]} API key in Settings.`,
    );
  }
  const model = getAiModel(provider);
  recordAiRun();
  try {
    const result = await generateText({
      model:
        provider === "openai"
          ? createOpenAI({ apiKey }).responses(model)
          : createAnthropic({ apiKey })(model),
      ...(provider === "openai" ? { providerOptions: { openai: { store: false } } } : {}),
      system,
      prompt,
      maxOutputTokens,
      abortSignal: options.signal,
    });
    if (!result.text.trim()) throw new Error("AI returned no text. Check the model or try again.");
    return result.text;
  } catch (error) {
    if (RetryError.isInstance(error)) error = error.lastError;
    // Provider error messages can contain key fragments or request data. Never relay them.
    if (APICallError.isInstance(error)) {
      if (error.statusCode === 401 || error.statusCode === 403)
        throw new Error(
          "AI authentication_error: check your provider key and permissions in Settings.",
        );
      if (
        /credit balance|billing|insufficient_quota|exceeded your current quota/i.test(error.message)
      )
        throw new Error("AI billing: check your provider account's credits and quota.");
      if (error.statusCode === 429 || error.statusCode === 529)
        throw new Error("AI rate limit: please try again shortly.");
      if (
        error.statusCode === 404 ||
        /model.*(?:not found|does not exist|access)/i.test(error.message)
      )
        throw new Error(
          "AI model unavailable: check the model ID and your provider access in Settings.",
        );
    }
    throw new Error("AI request failed. Check your provider settings or try again shortly.");
  }
};
