import "server-only";
import { cookies } from "next/headers";
import type { User } from "@supabase/supabase-js";
import { recordSignup } from "@/lib/signup-guard";
import { NEXT_PAGE_COOKIE, RETURNING_COOKIE, safeNextPath } from "@/lib/next-path";

/**
 * The last step of every sign-in (Google and other providers, email links,
 * passwords): applies the free-accounts-per-network check to new accounts,
 * remembers that this browser has signed in before, and returns the page the
 * visitor was going to.
 */
export async function finishSignIn(user: User, request: Request, next?: string | null): Promise<string> {
  const cookieStore = await cookies();
  const target = safeNextPath(next ?? cookieStore.get(NEXT_PAGE_COOKIE)?.value);
  try {
    await recordSignup(user, request.headers);
  } catch (err) {
    // Never let the free-account check break signing in.
    console.error("Sign-up network check failed:", err);
  }
  cookieStore.delete(NEXT_PAGE_COOKIE);
  cookieStore.set(RETURNING_COOKIE, "1", {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
  });
  return target;
}
