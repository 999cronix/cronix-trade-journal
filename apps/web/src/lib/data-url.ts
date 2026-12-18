/**
 * Turns a base64 `data:` URL into a Blob without fetch(): the page's CSP (`connect-src 'self'`)
 * blocks fetch() on data: URLs. Returns null when the URL is not a base64 data URL.
 */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;,]+)?(;[^,]*)?,(.*)$/s.exec(dataUrl);
  if (!match || !(match[2] ?? "").includes(";base64")) return null;
  const binary = atob(match[3] ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] ?? "application/octet-stream" });
}
