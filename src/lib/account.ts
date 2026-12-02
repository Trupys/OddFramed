import "server-only";
import { cache } from "react";
import type { AccountSummary } from "@/types";
import { createClient, type SessionUser } from "@/lib/supabase/server";
import { getUserSettings } from "@/lib/settings";

/**
 * Plan, storage used and photo count for the signed-in user. storage_used is
 * kept up to date by database triggers (see supabase/migrations).
 */
/** Google profile pictures come from here; anything else is ignored. */
const AVATAR_HOSTS = new Set(["lh3.googleusercontent.com"]);

/** The avatar URL if it's on an allowed host; otherwise null (the header shows the initial). */
function allowedAvatar(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && AVATAR_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

export const getAccountSummary = cache(async (user: SessionUser): Promise<AccountSummary> => {
  const supabase = await createClient();

  const [profileRes, countRes, settings] = await Promise.all([
    supabase.from("users").select("plan, storage_used").eq("id", user.id).maybeSingle(),
    supabase.from("photos").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    getUserSettings(user.id),
  ]);

  if (profileRes.error) throw new Error(`Could not load account: ${profileRes.error.message}`);
  if (countRes.error) throw new Error(`Could not count photos: ${countRes.error.message}`);

  const metadata = user.user_metadata;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return {
    id: user.id,
    name: settings.displayName || text(metadata.full_name) || text(metadata.name) || user.email?.split("@")[0] || "Account",
    email: user.email ?? "",
    // A photo uploaded in Settings wins over the Google picture.
    image: settings.avatarUrl || allowedAvatar(text(metadata.avatar_url) || text(metadata.picture)),
    plan: profileRes.data?.plan || "free",
    storageUsed: Number(profileRes.data?.storage_used) || 0,
    photoCount: countRes.count ?? 0,
  };
});
