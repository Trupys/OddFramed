import type { BrowserContext, Page } from "@playwright/test";
import fixtures from "./fixtures/data.json" with { type: "json" };

export const MOCK_SUPABASE = "http://127.0.0.1:54329";
export const MOCK_R2 = "http://127.0.0.1:54331";
export const OWNER = fixtures.users[0];
export const OTHER_USER = fixtures.users[1];

/** Restore the mock database and bucket to the fixture data. */
export async function resetMock() {
  await fetch(`${MOCK_SUPABASE}/__reset`, { method: "POST" });
}

export async function mockState(): Promise<{
  users: Record<string, unknown>[];
  collections: Record<string, unknown>[];
  photos: Record<string, unknown>[];
  objects: string[];
}> {
  return (await fetch(`${MOCK_SUPABASE}/__state`)).json();
}

/** Insert raw rows into the mock database. */
export async function seedRows(table: "photos" | "collections" | "users", rows: Record<string, unknown>[]) {
  await fetch(`${MOCK_SUPABASE}/__seed`, { method: "POST", body: JSON.stringify({ table, rows }) });
}

/** Changes a user's plan in the mock database (as the Stripe webhook would). */
export async function setPlan(userId: string, plan: "free" | "pro" | "ultra") {
  await fetch(`${MOCK_SUPABASE}/rest/v1/users?id=eq.${userId}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer test-service-role-key", "Content-Type": "application/json" },
    body: JSON.stringify({ plan }),
  });
}

/** Put a file straight into the mock R2 bucket. */
export async function putR2Object(key: string, body: string | Uint8Array, contentType = "image/jpeg") {
  await fetch(`${MOCK_R2}/photo-storage/${key}`, { method: "PUT", body: body as BodyInit, headers: { "content-type": contentType } });
}

/** The first bytes of a real JPEG, followed by padding: enough to pass the "is it really a photo" check. */
export function jpegBytes(length = 20): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
}

export async function r2ObjectExists(key: string) {
  return (await fetch(`${MOCK_R2}/photo-storage/${key}`, { method: "HEAD" })).status === 200;
}

/**
 * An unsigned JWT shaped like a real Supabase access token (sub, email,
 * user_metadata). The mock only reads "sub"; the app reads the rest via
 * getClaims(), exactly as with real tokens.
 */
type TestUser = { id: string; email: string; full_name: string; avatar_url: string | null };

export function testAccessToken(user: TestUser) {
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const claims = {
    sub: user.id,
    role: "authenticated",
    aud: "authenticated",
    exp: 4102444800,
    email: user.email,
    user_metadata: { full_name: user.full_name, avatar_url: user.avatar_url },
  };
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.test`;
}

/**
 * Log in as a fixture user by writing the Supabase session cookie that
 * @supabase/ssr reads (sb-<project-ref>-auth-token, base64url encoded).
 */
export async function loginAs(context: BrowserContext, baseURL: string, user: TestUser = OWNER) {
  const session = {
    access_token: testAccessToken(user),
    token_type: "bearer",
    expires_in: 31_536_000,
    expires_at: 4102444800,
    refresh_token: "test-refresh-token",
    user: {
      id: user.id,
      aud: "authenticated",
      role: "authenticated",
      email: user.email,
      app_metadata: { provider: "google" },
      user_metadata: { full_name: user.full_name, avatar_url: user.avatar_url },
    },
  };
  const ref = new URL(MOCK_SUPABASE).hostname.split(".")[0];
  await context.addCookies([
    {
      name: `sb-${ref}-auth-token`,
      value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
      url: baseURL,
    },
  ]);
}

/** Load every lazy image and wait for fonts so screenshots are deterministic. */
export async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const step = Math.max(200, Math.floor(window.innerHeight / 2));
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, 0);
    await Promise.all(
      Array.from(document.images).map((img) =>
        img.complete
          ? null
          : new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
            }),
      ),
    );
  });
  await page.waitForTimeout(600);
}
