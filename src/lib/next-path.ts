/** Cookie that remembers which page to open after signing in (set on the sign-in screen). */
export const NEXT_PAGE_COOKIE = "oddframed_next";
/** Cookie set after a successful sign-in, so the sign-in screen opens on "Sign in" next time. */
export const RETURNING_COOKIE = "oddframed_returning";

/** Only same-site paths like "/collections"; never "//evil.com", "/\evil.com" or "@evil.com". */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return "/";
  let path = value;
  try {
    path = decodeURIComponent(value);
  } catch {
    return "/";
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || /[\u0000-\u001f]/.test(path)) return "/";
  return path;
}

/** In the browser: remember the page to open after signing in (null forgets it). */
export function rememberNextPage(path: string | null, seconds = 1800) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${NEXT_PAGE_COOKIE}=${path ? encodeURIComponent(path) : ""}; path=/; max-age=${path ? seconds : 0}; samesite=lax${secure}`;
}
