import "server-only";

/**
 * Public settings as they were when the site was built (Next.js writes these
 * into the code, the same values the browser gets). Used when the server has
 * no value of its own: on Cloudflare they are set only for the build.
 */
const BUILT_IN: Record<string, string | undefined> = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_R2_PUBLIC_URL: process.env.NEXT_PUBLIC_R2_PUBLIC_URL,
};

/**
 * A server setting with stray spaces, line breaks and wrapping quotes removed.
 *
 * Values copied from .env.local into a hosting dashboard often keep their
 * quotes ("abc…") or pick up a trailing line break. Either one silently breaks
 * secrets: R2 then rejects every upload with "The request signature we
 * calculated does not match". Real keys never start or end with these.
 */
export function env(name: string): string | undefined {
  const raw = process.env[name] ?? BUILT_IN[name];
  if (raw == null) return undefined;
  let value = raw.trim();
  const first = value[0];
  if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) {
    value = value.slice(1, -1).trim();
  }
  return value || undefined;
}
