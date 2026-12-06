import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { fetchWithTimeout } from "@/lib/supabase/fetch";

/**
 * Keeps the Supabase login session fresh. Access tokens expire after an hour;
 * this refreshes them on each request and writes the new cookies, which
 * Server Components cannot do themselves.
 */
export async function proxy(request: NextRequest) {
  if (isCrossSiteWrite(request)) {
    return NextResponse.json({ error: "Requests must come from OddFramed itself." }, { status: 403 });
  }

  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    global: { fetch: fetchWithTimeout },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Responses that set auth cookies must never be cached and shared.
        Object.entries(headers).forEach(([header, value]) => response.headers.set(header, value));
      },
    },
  });

  // Refreshes the session if it has expired, and verifies it locally with
  // the project's public signing key (no round trip per request). Do not
  // remove. If Supabase is unreachable the page still loads (as signed out)
  // instead of hanging.
  try {
    await supabase.auth.getClaims();
  } catch (error) {
    console.error("Session refresh failed:", error);
  }

  return response;
}

/**
 * A change (upload, edit, delete, settings) sent by another website. Sign-in
 * cookies already aren't sent with those, so this is a second lock: browsers
 * always say where such a request comes from (Origin, Sec-Fetch-Site), and
 * only this site's own pages may change anything. Requests without those
 * headers (Stripe's signed webhook, scripts) are judged by the routes
 * themselves as before.
 */
function isCrossSiteWrite(request: NextRequest): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  const path = request.nextUrl.pathname;
  if (!path.startsWith("/api/") || path === "/api/stripe/webhook") return false;

  // Set by the browser itself; pages can't change it.
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return true;

  // Older browsers: the page's address must be the one this request was sent
  // to. (Compared with the Host header, the address the browser connected
  // to: Next.js may name its own address differently, e.g. "localhost".)
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || origin === "null" || !host) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export const config = {
  matcher: [
    // Everything except Next.js internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|fonts/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)",
  ],
};
