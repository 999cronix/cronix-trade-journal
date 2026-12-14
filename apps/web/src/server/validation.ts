/**
 * One place for turning untrusted request input into checked values. Everything here is
 * free of Next/DB imports so routes, server modules and tests can share it.
 */

const CODES = {
  400: "BAD_REQUEST",
  404: "NOT_FOUND",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  429: "RATE_LIMITED",
  502: "UPSTREAM_FAILED",
} as const;

/** A client-caused error: its message is safe to show, its status is the HTTP status. */
export class RequestError extends Error {
  readonly status: 400 | 404 | 409 | 413 | 429 | 502;
  readonly code: string;
  constructor(message: string, status: 400 | 404 | 409 | 413 | 429 | 502 = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code ?? CODES[status];
  }
}

export const DEFAULT_JSON_LIMIT = 1_048_576;
const MAX_DEPTH = 64;
const POLLUTING_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Copy of a parsed JSON value without prototype-pollution keys at any depth. */
export function stripProto<T>(value: T, depth = 0): T {
  if (depth > MAX_DEPTH) throw new RequestError("Invalid JSON body");
  if (Array.isArray(value)) return value.map((item) => stripProto(item, depth + 1)) as T;
  if (value && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value))
      if (!POLLUTING_KEYS.has(key)) clean[key] = stripProto(item, depth + 1);
    return clean as T;
  }
  return value;
}

const tooLarge = (message = "Payload too large") => new RequestError(message, 413);

/**
 * Reads the request body up to `maxBytes`, counting while it streams so a missing or lying
 * Content-Length cannot make the server buffer more.
 */
export async function readLimitedBody(
  request: Request,
  maxBytes: number,
  tooLargeMessage?: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(tooLargeMessage);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      // Not cancelled on purpose: the unread rest stays paused behind backpressure (nothing is
      // buffered) and the response closes the exchange. Cancelling a synthetic request body
      // makes undici throw an unhandled rejection.
      reader.releaseLock();
      throw tooLarge(tooLargeMessage);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * The only way a route reads a JSON body: size-limited, always an object, pollution keys
 * removed, and no parser text in the error. `optional` turns an empty body into `{}`.
 */
export async function readJsonBody<T extends Record<string, unknown> = Record<string, unknown>>(
  request: Request,
  options: { maxBytes?: number; optional?: boolean; tooLargeMessage?: string } = {},
): Promise<T> {
  const bytes = await readLimitedBody(
    request,
    options.maxBytes ?? DEFAULT_JSON_LIMIT,
    options.tooLargeMessage,
  );
  if (bytes.byteLength === 0) {
    if (options.optional) return {} as T;
    throw new RequestError("Invalid JSON body");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RequestError("Invalid JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new RequestError("Invalid JSON body");
  return stripProto(parsed as T);
}

/**
 * Body typed loosely for routes that check every field themselves with requireValue before use.
 * Prefer the default `unknown` typing plus the helpers below in new code.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LooseBody = Record<string, any>;

export const text = (value: unknown, max = 100_000): value is string =>
  typeof value === "string" && value.length <= max;

export const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const validDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

export const oneOf = <const T extends readonly string[]>(
  value: unknown,
  allowed: T,
): value is T[number] => typeof value === "string" && allowed.includes(value);

/** A list of short strings (tags, rules): checked, never coerced. */
export const stringList = (value: unknown, maxItems = 200, maxLength = 2000): value is string[] =>
  Array.isArray(value) && value.length <= maxItems && value.every((v) => text(v, maxLength));

/** Profit-attribution methods an account may use (see server/rebuild.ts). */
export const PROFIT_METHODS = ["fifo", "lifo", "wavg"] as const;

/** Like requireValue, but a missing resource answers 404 instead of 400. */
export function requireFound<T>(value: T, message: string): asserts value is NonNullable<T> {
  if (value === null || value === undefined || value === false)
    throw new RequestError(message, 404);
}
