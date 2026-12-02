import "server-only";
import { createClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "./fetch";
import { env } from "@/lib/env";

/** True when the service-role key is configured (needed for billing). */
export function hasAdminClient(): boolean {
  return Boolean(env("NEXT_PUBLIC_SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY"));
}

/**
 * Supabase client that bypasses Row Level Security. Server-only, and only for
 * trusted operations users must not do themselves (e.g. changing their plan
 * after a verified Stripe payment).
 */
export function createAdminClient() {
  const supabaseUrl = env("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing Supabase service role configuration (SUPABASE_SERVICE_ROLE_KEY)");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    global: { fetch: fetchWithTimeout },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
