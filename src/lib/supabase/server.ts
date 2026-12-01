import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { fetchWithTimeout } from "./fetch";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: fetchWithTimeout },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // src/proxy.ts refreshes the session cookies instead.
          }
        },
      },
    }
  );
}

/** The signed-in user as known from their verified session token. */
export interface SessionUser {
  id: string;
  email: string | null;
  user_metadata: Record<string, unknown>;
}

/**
 * The signed-in user for this request, or null. Cached per request so the
 * layout, page and metadata share one check.
 *
 * Uses getClaims(): the session token is verified locally against the
 * project's public signing key (fetched once and cached), so pages don't wait
 * for a round trip to Supabase Auth. API routes that change data use
 * getUser() instead (src/lib/api.ts), which also catches revoked sessions.
 *
 * Never wrap this (or cookies()) in try/catch: Next.js signals "this page
 * depends on the request" by throwing from cookies(), and catching it makes
 * Next pre-render logged-in pages as if nobody were signed in.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    user_metadata: (claims.user_metadata ?? {}) as Record<string, unknown>,
  };
});
