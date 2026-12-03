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

/**
 * Which ways to sign in are switched on in Supabase (Authentication ->
 * Sign In / Providers), read from its public settings and cached for five
 * minutes. Enabling a provider there makes its button appear here, with no
 * code change.
 */
export async function getSignInMethods(): Promise<SignInMethods> {
  const fallback: SignInMethods = { providers: ["google"], email: false };
  const url = env("NEXT_PUBLIC_SUPABASE_URL");
  const key = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!url || !key) return fallback;
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: key },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return fallback;
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    const enabled = settings.external ?? {};
    const providers = OAUTH_PROVIDERS.filter((p) => enabled[p] === true);
    return {
      providers: providers.length ? providers : fallback.providers,
      email: enabled.email === true,
    };
  } catch {
    return fallback;
  }
}
