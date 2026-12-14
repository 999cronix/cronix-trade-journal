const OLLAMA_URL = "http://127.0.0.1:11434/api/chat";
const OLLAMA_TIMEOUT_MS = 180_000;

/**
 * A model on this computer, through Ollama's chat API. Local only: the address is fixed and
 * redirects are refused, so a prompt can never be sent anywhere else.
 */
export const runOllama = async (opts: {
  prompt: string;
  system: string;
  model: string;
  signal?: AbortSignal;
  /** JSON schema the answer must follow (Ollama's structured output) */
  format?: object;
}): Promise<string> => {
  const signal = AbortSignal.any([
    AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    ...(opts.signal ? [opts.signal] : []),
  ]);
  let response: Response;
  try {
    response = await fetch(OLLAMA_URL, {
      method: "POST",
      redirect: "error",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: opts.model,
        stream: false,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.prompt },
        ],
        ...(opts.format ? { format: opts.format } : {}),
      }),
    });
  } catch {
    if (opts.signal?.aborted) throw new Error("AI request cancelled.");
    throw new Error(
      "Ollama is not reachable on this computer. Start it (ollama serve) and check the model in Settings.",
    );
  }
  if (!response.ok)
    throw new Error(
      "Ollama could not answer. Check that the model is installed (ollama pull <model>).",
    );
  const data = (await response.json().catch(() => null)) as {
    message?: { content?: unknown };
  } | null;
  const text = typeof data?.message?.content === "string" ? data.message.content.trim() : "";
  if (!text) throw new Error("Ollama returned no text. Check the model or try again.");
  return text;
};
