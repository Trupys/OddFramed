import "server-only";
import { env } from "@/lib/env";

/** Sign-in providers the sign-in screen knows how to show, in display order. */
export const OAUTH_PROVIDERS = ["google", "apple", "github", "azure", "facebook", "discord", "twitter", "linkedin_oidc"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export interface SignInMethods {
  providers: OAuthProvider[];
  /** Email and password. */
  email: boolean;
}

/** How long the answer is kept before asking Supabase again. */
const CACHE_MS = 5 * 60_000;
let cached: { methods: SignInMethods; until: number } | null = null;

/**
 * Which ways to sign in are switched on in Supabase (Authentication ->
 * Sign In / Providers), read from its public settings and kept in memory for
 * five minutes. Enabling a provider there makes its button appear here, with
 * no code change. (Kept here rather than in Next.js's fetch cache, which is
 * read-only on Cloudflare.)
 */
export async function getSignInMethods(): Promise<SignInMethods> {
  if (cached && Date.now() < cached.until) return cached.methods;
  const fallback: SignInMethods = { providers: ["google"], email: false };
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const key = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!url || !key) return fallback;
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return fallback;
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    const enabled = settings.external ?? {};
    const providers = OAUTH_PROVIDERS.filter((p) => enabled[p] === true);
    const methods: SignInMethods = {
      providers: providers.length ? providers : fallback.providers,
      email: enabled.email === true,
    };
    // Only real answers are kept: after a failure the next page asks again.
    cached = { methods, until: Date.now() + CACHE_MS };
    return methods;
  } catch {
    return fallback;
  }
}
