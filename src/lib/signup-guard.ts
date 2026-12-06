import "server-only";
import { createHmac } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { createAdminClient, hasAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/**
 * Limits free accounts per network.
 *
 * At sign-up we store HMAC(secret, ip) — never the IP itself — and count how
 * many other accounts were created from the same network recently. Past the
 * limit, the new account keeps working but can't upload on the free plan
 * (checked in src/lib/photos.ts and enforced by the database).
 *
 * Needs SUPABASE_SERVICE_ROLE_KEY and SIGNUP_IP_SECRET; does nothing without them.
 * Households and offices share an address, so the limit is deliberately not 1.
 */
export function freeAccountsPerNetwork(): number {
  const configured = Number(env("FREE_ACCOUNTS_PER_NETWORK"));
  return Number.isInteger(configured) && configured > 0 ? configured : 2;
}
const WINDOW_DAYS = 30;
const RETENTION_DAYS = 90;
// Accounts are checked once, at their first sign-in, if that is within a few
// days of creating them (time enough to open a confirmation email).
const NEW_ACCOUNT_MS = 3 * 86_400_000;

/** True on Cloudflare Workers, where the site is hosted. */
const onCloudflare = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/**
 * The visitor's address. On Cloudflare it comes from CF-Connecting-IP, which
 * Cloudflare itself sets (a visitor can't fake it); the X-Forwarded-For chain
 * there starts with whatever the visitor sent. Elsewhere (Node, the tests) it
 * comes from the proxy in front, as X-Real-IP or X-Forwarded-For.
 */
export function clientIp(headers: Headers): string | null {
  const ip = onCloudflare
    ? headers.get("cf-connecting-ip")
    : headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0];
  return ip?.trim() || null;
}

export async function recordSignup(user: User, headers: Headers): Promise<void> {
  const secret = env("SIGNUP_IP_SECRET");
  if (!secret || !hasAdminClient()) return;
  const admin = createAdminClient();
  try {
    await checkNewAccount(admin, secret, user, headers);
  } finally {
    // Keep the hashes only as long as they are useful (the Privacy page says
    // 90 days). Done on every sign-in; the database also does it daily.
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString();
    const { error } = await admin.from("signup_ips").delete().lt("created_at", cutoff);
    if (error) console.error("Could not clear old sign-up records:", error.message);
  }
}

async function checkNewAccount(admin: ReturnType<typeof createAdminClient>, secret: string, user: User, headers: Headers): Promise<void> {
  const createdAt = Date.parse(user.created_at);
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > NEW_ACCOUNT_MS) return;

  const ip = clientIp(headers);
  if (!ip) return;
  const ipHash = createHmac("sha256", secret).update(ip).digest("hex");
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();

  const { data: inserted, error: insertError } = await admin
    .from("signup_ips")
    .upsert({ user_id: user.id, ip_hash: ipHash }, { onConflict: "user_id", ignoreDuplicates: true })
    .select("user_id");
  if (insertError) throw insertError;
  if (!inserted?.length) return; // checked at an earlier sign-in

  const { count, error: countError } = await admin
    .from("signup_ips")
    .select("user_id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since)
    .neq("user_id", user.id);
  if (countError) throw countError;

  if ((count ?? 0) >= freeAccountsPerNetwork()) {
    const { error } = await admin.from("users").update({ free_uploads_blocked: true }).eq("id", user.id);
    if (error) throw error;
  }
}
