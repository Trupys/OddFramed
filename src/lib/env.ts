import "server-only";

/**
 * A server setting with stray spaces, line breaks and wrapping quotes removed.
 *
 * Values copied from .env.local into the Vercel dashboard often keep their
 * quotes ("abc…") or pick up a trailing line break. Either one silently breaks
 * secrets: R2 then rejects every upload with "The request signature we
 * calculated does not match". Real keys never start or end with these.
 */
export function env(name: string): string | undefined {
  const raw = process.env[name];
  if (raw == null) return undefined;
  let value = raw.trim();
  const first = value[0];
  if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) {
    value = value.slice(1, -1).trim();
  }
  return value || undefined;
}
