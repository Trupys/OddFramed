/** fetch with a time limit, so a slow Supabase never hangs a page. */
export const SUPABASE_TIMEOUT_MS = 10_000;

export function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(SUPABASE_TIMEOUT_MS) });
}
