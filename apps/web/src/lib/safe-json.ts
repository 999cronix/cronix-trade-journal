/** Parses JSON read from a database column; a damaged or missing value yields the fallback. */
export const safeJsonParse = <T>(raw: string | null | undefined, fallback: T): T => {
  if (raw === null || raw === undefined || raw === "") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};
