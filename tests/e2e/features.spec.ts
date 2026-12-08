import path from "node:path";
import { readFileSync } from "node:fs";
import type { APIRequestContext, Page } from "@playwright/test";
import { newContext, test, expect } from "../test";
import Stripe from "stripe";
import exifr from "exifr";
import {
  MOCK_R2,
  MOCK_SUPABASE,
  OTHER_USER,
  OWNER,
  loginAs,
  mockState,
  jpegBytes,
  putR2Object,
  r2ObjectExists,
  resetMock,
  seedRows,
  setPlan,
  settle,
  testAccessToken,
} from "../helpers";

// Functional tests of the signed-in product: upload, limits, collections,
// sorting, editing, deleting, privacy between users, and API safety checks.
// They run against the mock Supabase/R2 (tests/mock-supabase.mjs).

const IMAGES = path.join(__dirname, "..", "fixtures", "images");

test.beforeEach(async () => {
  await resetMock();
});

async function openProfileMenu(page: Page, name = OWNER.full_name) {
  await page.getByRole("button", { name: new RegExp(name) }).click();
}

const ownerPhotos = async () => (await mockState()).photos.filter((p) => p.user_id === OWNER.id);
const ownerRow = async () => (await mockState()).users.find((u) => u.id === OWNER.id)!;
type SettingsRow = { theme: string; font: string; display_name: string | null; avatar_key: string | null; cameras: string[]; lenses: string[]; default_collection: string | null; strip_location: boolean; map_card: string[]; map_pin_size: string };
const ownerSettings = async () =>
  ((await mockState()) as unknown as { user_settings: (SettingsRow & { user_id: string })[] }).user_settings.find((r) => r.user_id === OWNER.id)!;
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();
/** A phone: touch screen, iPhone-sized. */
const PHONE = { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true };

/** A real JPEG padded past the backup route's 4 MB limit (decoders ignore the padding). */
function bigJpeg() {
  return Buffer.concat([readFileSync(path.join(IMAGES, "arch-landscape.jpg")), Buffer.alloc(5 * 1024 * 1024)]);
}

test.describe("signed out", () => {
  test("photo pages send visitors to the sign-in card, and remember where they were going", async ({ page, context }) => {
    for (const [url, next] of [
      ["/collections", "/collections"],
      ["/collections/lisbon?photo=p02", "/collections/lisbon?photo=p02"],
      ["/settings", "/settings"],
    ]) {
      await page.goto(url);
      await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible();
      await expect(page).toHaveURL(/\/$/); // ?next= is tidied away once remembered
      const cookie = (await context.cookies()).find((c) => c.name === "oddframed_next");
      expect(decodeURIComponent(cookie?.value ?? "")).toBe(next);
    }
    // Opening the sign-in screen directly forgets it again.
    await page.goto("/");
    await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible();
    await expect.poll(async () => (await context.cookies()).some((c) => c.name === "oddframed_next")).toBe(false);
  });

  test("sign-in screen: first visits start on Create account, returning ones on Sign in", async ({ page, context, baseURL }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign up with Google" })).toBeVisible();
    await expect(page.getByRole("figure", { name: /preview of OddFramed/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Terms" }).first()).toHaveAttribute("href", "/terms");
    await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");

    // The tabs work with the keyboard.
    await page.getByRole("tab", { name: "Create account" }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Sign in" })).toBeFocused();
    await expect(page.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("tab", { name: "Create account" })).toHaveAttribute("aria-selected", "true");

    await context.addCookies([{ name: "oddframed_returning", value: "1", url: baseURL! }]);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });

  test("sign-in preview: pointing at a photo shows its details; a switch shows satellite photos", async ({ page }) => {
    await page.goto("/");
    const preview = page.getByRole("figure", { name: /preview of OddFramed/ });
    await expect(preview).toContainText("Glenfinnan Viaduct");
    const italy = preview.getByRole("button", { name: "Show the photo from Italy" });
    await italy.hover();
    await expect(italy).toHaveAttribute("aria-pressed", "true");
    await expect(preview).toContainText("Forest waterfall");
    await expect(preview).toContainText("Fujifilm X-T5");
    await expect(preview).not.toContainText("Glenfinnan Viaduct");

    await expect(preview.locator('img[src="/preview/map.webp"]')).toBeVisible();
    await preview.getByRole("button", { name: "Satellite view" }).click();
    await expect(preview.locator('img[src="/preview/map-satellite.webp"]')).toBeVisible();
  });

  test("sign-in on a phone: just the preview under the form, and every preview photo can be tapped", async ({ browser, baseURL }) => {
    const context = await newContext(browser, PHONE);
    const page = await context.newPage();
    await page.goto(baseURL!);
    await expect(page.getByText("Every photo pinned on a map")).toBeHidden();
    const preview = page.getByRole("figure", { name: /preview of OddFramed/ });
    for (const [country, title] of [["Italy", "Forest waterfall"], ["Scotland", "Glenfinnan Viaduct"], ["Lithuania", "Winter road"], ["Scotland", "Glenfinnan Viaduct"]]) {
      const photo = preview.getByRole("button", { name: `Show the photo from ${country}` });
      await photo.tap({ timeout: 5_000 }); // fails if anything covers it
      await expect(photo).toHaveAttribute("aria-pressed", "true");
      await expect(preview).toContainText(title);
    }
    await context.close();
  });

  test("a failed sign-in shows a message once, without leaving it in the address bar", async ({ page }) => {
    await page.goto("/?auth_error=true");
    await expect(page.getByText("Sign-in didn't complete. Please try again.")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test("privacy and terms pages are public and linked from every page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "What we store" })).toBeVisible();
    await expect(page).toHaveTitle("Privacy · OddFramed");
    await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
    await expect(page.getByRole("heading", { name: "Your photos stay yours" })).toBeVisible();
    const html = await (await page.request.get("/")).text();
    expect(html).toContain('property="og:image"');
    expect(html).toContain('rel="manifest"');
    expect((await page.request.get("/robots.txt")).status()).toBe(200);
    expect(await (await page.request.get("/sitemap.xml")).text()).toContain("/privacy");
    expect((await page.request.get("/favicon.ico")).status()).toBe(200);
    // Icons for search results, tabs and phone home screens, all in the page.
    // Versioned (?v=…), so a new logo replaces the one search engines and browsers kept.
    for (const icon of ["/favicon.ico", "/icons/icon-192.png", "/icons/favicon.svg", "/icons/apple-touch-icon.png"]) {
      expect(html).toMatch(new RegExp(`href="${icon.replace(/[.]/g, "\\.")}\\?v=\\d+"`));
      expect((await page.request.get(icon)).status()).toBe(200);
    }
    expect(html).toContain('rel="apple-touch-icon"');
  });

  type SentEmail = { type: string; email: string; redirect_to: string; token_hash: string };
  const sentEmails = async () => ((await mockState()) as unknown as { emails: SentEmail[] }).emails;
  const password = (page: Page) => page.getByLabel(/^Password/);

  test("search engines: titles, addresses, structured data, sitemap and the public pages", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("OddFramed · Your photos on a map");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://www.oddframed.com");
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(data["@graph"].map((item: { "@type": string }) => item["@type"])).toEqual(["WebSite", "Organization", "WebApplication"]);
    expect(data["@graph"][0]).toMatchObject({ name: "OddFramed", url: "https://www.oddframed.com/" });
    await expect(page.locator('a[href="/about"]')).toHaveCount(1); // "How OddFramed works", shown on tall screens

    // The sign-in screen links the plans.
    await page.getByRole("link", { name: "Free plan" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page).toHaveTitle("Plans · OddFramed");
    await expect(page.getByRole("heading", { level: 1, name: "OddFramed plans" })).toBeAttached();
    await expect(page.getByRole("heading", { name: "Free · $0" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pro · $3.99 / month" })).toBeVisible();
    await expect(page.getByText("Coming soon").first()).toBeVisible(); // no payments in tests
    expect(await page.locator('script[type="application/ld+json"]').textContent()).toContain('"@type":"BreadcrumbList"');

    await page.getByRole("article").getByRole("link", { name: "About" }).click();
    await expect(page).toHaveTitle("About · OddFramed");
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://www.oddframed.com/about");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /opengraph-image\.jpg/);

    const sitemap = await (await page.request.get("/sitemap.xml")).text();
    for (const address of ["/about", "/pricing", "/privacy", "/terms"]) expect(sitemap).toContain(`https://www.oddframed.com${address}</loc>`);
    const robots = await (await page.request.get("/robots.txt")).text();
    expect(robots).toContain("Allow: /about");
    expect(robots).toContain("Allow: /pricing");
    expect(robots).toContain("Disallow: /collections");
  });

  test("sign-in shows every method switched on in Supabase, including email and password", async ({ page }) => {
    await page.goto("/");
    // The mock has Google, Apple, GitHub and email switched on.
    await expect(page.getByRole("button", { name: "Continue with Apple" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Microsoft" })).toHaveCount(0); // not switched on

    const createAccount = page.getByRole("button", { name: "Create account", exact: true });
    await page.getByLabel("Email address").fill("not-an-email");
    await createAccount.click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();

    await page.getByLabel("Email address").fill("photographer@example.com");
    await password(page).fill("short");
    await createAccount.click();
    await expect(page.getByText("Use at least 8 characters, including an uppercase letter, a number and a special character (like ! ? # or %).")).toBeVisible();

    // Long enough, but missing kinds of characters: it says which ones.
    await password(page).fill("a long password");
    await createAccount.click();
    await expect(page.getByText("Your password needs an uppercase letter, a number and a special character (like ! ? # or %).")).toBeVisible();
    await password(page).fill("A long password");
    await createAccount.click();
    await expect(page.getByText("Your password needs a number and a special character (like ! ? # or %).")).toBeVisible();

    await password(page).fill("Long-Password-1");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password(page)).toHaveAttribute("type", "text");
    await createAccount.click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    await expect(page.getByText("photographer@example.com")).toBeVisible();
    expect(await sentEmails()).toEqual([
      expect.objectContaining({ type: "signup", email: "photographer@example.com", redirect_to: expect.stringMatching(/\/auth\/callback$/) }),
    ]);
  });

  test("email accounts confirm their address, then sign in with their password", async ({ page, context }) => {
    await page.goto("/");
    await page.getByLabel("Email address").fill("photographer@example.com");
    await password(page).fill("Long-Password-1");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();

    // Not confirmed yet: the form says so and can send the link again.
    await page.getByRole("button", { name: "Use a different email" }).click();
    await page.getByRole("tab", { name: "Sign in" }).click();
    await password(page).fill("Long-Password-1");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Confirm your email first")).toBeVisible();
    await page.getByRole("button", { name: "Send the link again" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    const sent = await sentEmails();
    expect(sent.map((e) => e.type)).toEqual(["signup", "signup"]);

    // The link in the email confirms the address and signs in.
    await page.goto(`/auth/callback?token_hash=${sent[1].token_hash}&type=signup`);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("button", { name: /photographer/ })).toBeVisible();

    // Later, on a fresh visit to a protected page: wrong password, then the right one.
    await context.clearCookies();
    await page.goto("/?next=/settings");
    await page.getByRole("tab", { name: "Sign in" }).click();
    await page.getByLabel("Email address").fill("photographer@example.com");
    await password(page).fill("not my password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Wrong email or password.")).toBeVisible();
    await password(page).fill("Long-Password-1");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    expect((await context.cookies()).map((c) => c.name)).toContain("oddframed_returning");
  });

  test("a forgotten password is reset from an emailed link that opens Settings", async ({ page, context }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    const reset = (await sentEmails()).find((e) => e.type === "recovery")!;
    expect(reset).toMatchObject({ email: OWNER.email, redirect_to: expect.stringMatching(/\/auth\/callback$/) });

    await page.goto(`/auth/callback?token_hash=${reset.token_hash}&type=recovery`);
    await expect(page).toHaveURL(/\/settings\?password=reset$/);
    await expect(page.getByText("Choose a new password")).toBeVisible();
    await page.getByLabel("New password").fill("short");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Use at least 8 characters, including an uppercase letter, a number and a special character (like ! ? # or %).")).toBeVisible();
    await page.getByLabel("New password").fill("My-new-password-2");
    await page.getByRole("button", { name: "Save password" }).click();
    await saved(page);
    await expect(page).toHaveURL(/\/settings$/);

    // The new password signs in.
    await context.clearCookies();
    await page.goto("/");
    await page.getByRole("tab", { name: "Sign in" }).click();
    await page.getByLabel("Email address").fill(OWNER.email);
    await password(page).fill("My-new-password-2");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(OWNER.full_name) })).toBeVisible();
  });

  test("a used or made-up email link doesn't sign in", async ({ page }) => {
    await page.goto("/auth/callback?token_hash=made-up&type=recovery");
    await expect(page.getByText("Sign-in didn't complete. Please try again.")).toBeVisible();
    await page.goto("/auth/callback?token_hash=made-up&type=invite");
    await expect(page.getByText("Sign-in didn't complete. Please try again.")).toBeVisible();
  });

  test("APIs refuse anonymous requests", async ({ request }) => {
    expect((await request.post("/api/upload/presign", { data: { fileName: "a.jpg", fileSize: 10 } })).status()).toBe(401);
    expect((await request.post("/api/collections", { data: { title: "Hack" } })).status()).toBe(401);
    expect((await request.delete("/api/photos/p01")).status()).toBe(401);
    expect((await request.post("/api/auth/finish")).status()).toBe(401);
  });

  test("after signing in, the visitor lands on the page they were going to", async ({ playwright, baseURL }) => {
    const ctx = await playwright.request.newContext({
      baseURL,
      storageState: {
        cookies: [
          { name: "sb-127-auth-token-code-verifier", value: "base64-" + Buffer.from(JSON.stringify("test-verifier")).toString("base64url"), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const },
          { name: "oddframed_next", value: encodeURIComponent("/collections/lisbon?photo=p02"), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const },
        ],
        origins: [],
      },
    });
    const res = await ctx.get("/auth/callback?code=newuser-77", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toBe("/collections/lisbon?photo=p02"); // relative: stays on this site
    const cookies = (await ctx.storageState()).cookies;
    expect(cookies.find((c) => c.name === "oddframed_returning")?.value).toBe("1");
    expect(cookies.some((c) => c.name === "oddframed_next" && c.value)).toBe(false);

    // Only paths on this site are followed, percent-encoded.
    for (const [next, location] of [
      ["//evil.example/x", "/"],
      ["/\\evil.example", "/"],
      ["https://evil.example", "/"],
      // Paths a browser would resolve to "//evil.example": refused too.
      ["/.//evil.example", "/"],
      ["/%2e//evil.example", "/"],
      ["/a/..//evil.example", "/"],
      ["/collections/šiauliai", "/collections/%C5%A1iauliai"],
    ]) {
      const ctx2 = await playwright.request.newContext({
        baseURL,
        storageState: {
          cookies: [
            { name: "sb-127-auth-token-code-verifier", value: "base64-" + Buffer.from(JSON.stringify("test-verifier")).toString("base64url"), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const },
            { name: "oddframed_next", value: encodeURIComponent(next), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const },
          ],
          origins: [],
        },
      });
      const signedIn = await ctx2.get("/auth/callback?code=newuser-78", { maxRedirects: 0 });
      expect(signedIn.headers()["location"]).toBe(location);
    }
  });

  test("failed sign-in returns to this site only", async ({ request }) => {
    const res = await request.get("/auth/callback?code=bad&next=//evil.example", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toBe("/?auth_error=true");
  });

  test("sign-up explains when Supabase can't send its email", async ({ page }) => {
    // Without a custom email sender, Supabase only writes to the project's team.
    await page.goto("/");
    await page.getByLabel("Email address").fill("someone@not-on-the-team.example");
    await password(page).fill("Long-Password-1");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByText("We can't send emails right now, so this can't be finished by email.")).toBeVisible();
  });
});

test.describe("signed in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!);
  });

  test("profile menu shows plan, storage and photo count", async ({ page }) => {
    await page.goto("/collections");
    await openProfileMenu(page);
    await expect(page.getByText("free plan", { exact: true })).toBeVisible();
    await expect(page.getByText("11 / 100 photos")).toBeVisible();
    await expect(page.getByText("647.46 KB / 1 GB")).toBeVisible();
  });

  test("Ultra has no photo limit: the menu, Settings and plans show ∞", async ({ page }) => {
    await setPlan(OWNER.id, "ultra");
    await page.goto("/collections");
    await openProfileMenu(page);
    await expect(page.getByText("ultra plan", { exact: true })).toBeVisible();
    await expect(page.getByText("11 / ∞ photos")).toBeVisible();
    await expect(page.getByText("647.46 KB / 250 GB")).toBeVisible();
    await page.goto("/settings");
    await expect(page.getByText("647.46 KB of 250 GB · 11 of ∞ photos")).toBeVisible();
    // Only Ultra shows ∞; Pro has a (much higher) cap.
    await page.goto("/pricing");
    await expect(page.getByText("∞ Photos")).toHaveCount(1);
    await expect(page.getByText("Unlimited Full-Resolution Photos")).toBeVisible();
    await expect(page.getByText("10,000 Photos")).toBeVisible();
    await expect(page.getByText("Up to 10,000 Full-Resolution Photos")).toBeVisible();
    // The server's own limit check lets an Ultra account keep adding photos.
    const presign = await page.request.post("/api/upload/presign", { data: { fileName: "x.jpg", fileSize: 100, contentType: "image/jpeg" } });
    expect(presign.status()).toBe(200);
  });

  test("upload reads GPS and camera data from the photo and saves it", async ({ page }) => {
    await setPlan(OWNER.id, "pro"); // room for new collections (free has 3, and this account already has more)
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));

    await page.locator('img[alt="Exif paris"]').locator("..").click(); // the tile (its hover overlay takes the click)
    await expect(page.getByPlaceholder("e.g. 35.6895, 139.6917")).toHaveValue("48.8584, 2.2945");
    await page.locator("#upload-title").fill("Eiffel at dusk");
    await page.getByRole("switch", { name: "Different collection" }).click();
    await page.locator("#upload-collection").fill("Kelionė į Paryžių");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: /Upload All/ }).click();

    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const saved = (await ownerPhotos()).find((p) => p.title === "Eiffel at dusk")!;
    expect(saved).toBeTruthy();
    expect(saved).toMatchObject({
      collection_slug: "kelione-i-paryziu",
      camera: "Canon EOS R50",
      lens: "RF 50mm F1.8 STM",
      aperture: "2.8",
      shutter_speed: "1/250",
      iso: "400",
      latitude: 48.8584,
      width: 600,
      height: 400,
    });
    expect(Math.abs(Number(saved.longitude) - 2.2945)).toBeLessThan(1e-6);
    expect(String(saved.taken_at)).toMatch(/^2025-07-14T/);
    expect(String(saved.r2_key)).toMatch(new RegExp(`^photos/${OWNER.id}/`));
    expect(saved.file_size).toBe(42943); // real size read back from storage
    expect(await r2ObjectExists(String(saved.r2_key))).toBe(true);

    const collection = (await mockState()).collections.find((c) => c.slug === "kelione-i-paryziu");
    expect(collection).toMatchObject({ title: "Kelionė į Paryžių", user_id: OWNER.id });

    // The page refreshed: new collection and updated counts are visible.
    await expect(page.getByRole("heading", { name: "Kelionė į Paryžių" })).toBeVisible();
    await openProfileMenu(page);
    await expect(page.getByText("12 / 10,000 photos")).toBeVisible(); // Pro (set above)
  });

  test("a photo without GPS keeps an empty location (no invented 20, 0)", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await page.locator('img[alt="Arch landscape"]').locator("..").click(); // the tile (its hover overlay takes the click)
    await page.waitForTimeout(3000); // let the mini map load and settle
    await expect(page.getByPlaceholder("e.g. 35.6895, 139.6917")).toHaveValue("");
    await page.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Missing Locations" })).toBeVisible();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const saved = (await ownerPhotos()).find((p) => p.title === "Arch landscape")!;
    expect(saved.collection_slug).toBe("unsorted");
    expect(saved.taken_at).toBeNull(); // no date in the file: none is invented
    expect(saved.latitude).toBeNull();
    expect(saved.longitude).toBeNull();
  });

  test("upload: one collection for every photo, a different one for a single photo, or each its own", async ({ page }) => {
    await setPlan(OWNER.id, "pro"); // room for new collections (free has 3, and this account already has more)
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["exif-paris.jpg", "arch-landscape.jpg"].map((file) => path.join(IMAGES, file)));
    const dialog = page.getByRole("dialog", { name: "Upload photos" });
    await expect(dialog.locator('img[alt="Arch landscape"]')).toBeVisible({ timeout: 15_000 });

    // On at first: one field for every photo, offering the collections there are, or a new name.
    const oneCollection = page.getByRole("switch", { name: "Upload into one collection" });
    await expect(oneCollection).toHaveAttribute("aria-checked", "true");
    const batch = page.locator("#upload-batch-collection");
    const list = page.getByRole("listbox", { name: "Collections" });
    await batch.click();
    await expect(list.getByRole("option", { name: "Lisbon" })).toBeVisible();
    await batch.fill("Summer");
    await expect(list.getByRole("option")).toHaveText(["New collection “Summer”"]);
    await list.getByRole("option", { name: "New collection “Summer”" }).click();
    await expect(batch).toHaveValue("Summer");
    await expect(list).toBeHidden();

    // A photo has no collection field of its own, only "Different collection".
    await dialog.locator('img[alt="Exif paris"]').locator("..").click();
    await expect(page.locator("#upload-collection")).toHaveCount(0);
    await expect(page.getByText("Goes to Summer with the others")).toBeVisible();
    await page.getByRole("switch", { name: "Different collection" }).click();
    await page.locator("#upload-collection").fill("ice");
    await list.getByRole("option", { name: "Iceland" }).click();
    await expect(page.locator("#upload-collection")).toHaveValue("Iceland");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });
    let photos = await ownerPhotos();
    expect(photos.find((p) => p.title === "Exif paris")?.collection_slug).toBe("iceland");
    expect(photos.find((p) => p.title === "Arch landscape")?.collection_slug).toBe("summer");

    // Switched off: no shared field; each photo chooses its own (Escape closes just the list).
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await expect(dialog.locator('img[alt="Arch landscape"]')).toBeVisible({ timeout: 15_000 });
    await oneCollection.click();
    await expect(oneCollection).toHaveAttribute("aria-checked", "false");
    await expect(batch).toHaveCount(0);
    await dialog.locator('img[alt="Arch landscape"]').locator("..").click();
    await expect(page.getByRole("switch", { name: "Different collection" })).toHaveCount(0);
    await page.locator("#upload-collection").fill("Tokyo");
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(page.locator("#upload-title")).toBeVisible(); // still on this photo
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });
    photos = await ownerPhotos();
    expect(photos.filter((p) => p.title === "Arch landscape").map((p) => p.collection_slug).sort()).toEqual(["summer", "tokyo"]);
  });

  test("upload: one bar shows the whole upload in place of the button; a failed photo doesn't stop the others", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["exif-paris.jpg", "arch-landscape.jpg"].map((file) => path.join(IMAGES, file)));
    const dialog = page.getByRole("dialog", { name: "Upload photos" });
    await expect(dialog.locator('img[alt="Arch landscape"]')).toBeVisible({ timeout: 15_000 });
    // One photo is refused by the server; photo storage is slow for the rest.
    // (Photos go up a few at a time, so it's picked by name, not by order.)
    let refuse = true;
    await page.route("**/api/upload/presign", (route) =>
      refuse && route.request().postDataJSON()?.fileName === "exif-paris.jpg"
        ? route.fulfill({ status: 403, json: { error: "Not this one." } })
        : route.continue(),
    );
    await page.route(/127\.0\.0\.1:54331/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });

    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    const bar = page.getByRole("progressbar", { name: "Upload progress" });
    await expect(bar).toBeVisible();
    await expect(page.getByRole("button", { name: /Upload All/ })).toHaveCount(0);
    await expect(dialog).toContainText("Uploading 2 of 2");
    await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(50);

    // The failed one stays, saying why; the other one was uploaded.
    await expect(page.getByRole("button", { name: /Upload All/ })).toContainText("Try again", { timeout: 15_000 });
    await expect(bar).toHaveCount(0);
    await expect(dialog).toContainText("1 failed");
    await expect(dialog).toContainText("Not this one.");
    let photos = await ownerPhotos();
    expect(photos.some((p) => p.title === "Arch landscape")).toBe(true);
    expect(photos.some((p) => p.title === "Exif paris")).toBe(false);

    // Trying again sends only the failed one, then the window closes.
    refuse = false;
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });
    photos = await ownerPhotos();
    expect(photos.filter((p) => p.title === "Arch landscape")).toHaveLength(1);
    expect(photos.filter((p) => p.title === "Exif paris")).toHaveLength(1);
  });

  test("after an upload the window stays as it is until it closes, with no flash of its start", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await expect(page.getByRole("dialog").locator('img[alt="Exif paris"]')).toBeVisible({ timeout: 15_000 });
    // Every frame from here on: once the bar shows, the Upload button and "Add more" never come back.
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[] };
      w.seen = [];
      const tick = () => {
        const dialog = document.querySelector('[role="dialog"][aria-label="Upload photos"]');
        if (!dialog) return;
        const state = dialog.querySelector('[role="progressbar"]') ? "bar" : dialog.querySelector('[aria-label="Add more photos"]') ? "ready" : "other";
        if (w.seen.at(-1) !== state) w.seen.push(state);
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("dialog", { name: "Upload photos" })).toHaveCount(0, { timeout: 15_000 });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["ready", "bar"]);
    await expect(page.locator(".mapboxgl-marker").getByRole("button", { name: "Open Exif paris" })).toBeVisible(); // on the map already
  });

  test("photos without a location are placed one by one, each named, and can be skipped", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["exif-paris.jpg", "arch-landscape.jpg", "scan.tiff"].map((f) => path.join(IMAGES, f)));
    await expect(page.locator('img[alt="Scan"]')).toBeVisible({ timeout: 30_000 });
    // No notice box: the tiles say "No location", and a red mark by the photo count places them.
    await expect(page.getByText("no location yet")).toHaveCount(0);
    await expect(page.getByText("No location", { exact: true })).toHaveCount(2);

    await page.getByRole("button", { name: "2 without a location, add them" }).click();
    const first = page.getByRole("dialog", { name: "Location of Arch landscape" });
    await expect(first).toContainText("Photo 1 of 2");
    // It starts where the batch's other photo was taken (Paris).
    await expect(first).toContainText("Lat: 48.8584, Lng: 2.2945");
    await first.getByRole("button", { name: "Apply Location" }).click();
    const second = page.getByRole("dialog", { name: "Location of Scan" });
    await expect(second).toContainText("Photo 2 of 2");
    await second.getByRole("button", { name: "Skip" }).click();
    await expect(second).toHaveCount(0);

    await expect(page.getByRole("button", { name: "1 without a location, add it" })).toBeVisible();
    await expect(page.getByText("No location", { exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Missing Locations" })).toBeVisible();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 30_000 });

    const photos = await ownerPhotos();
    const arch = photos.find((p) => p.title === "Arch landscape")!;
    expect(Number(arch.latitude)).toBeCloseTo(48.8584, 3);
    expect(Number(arch.longitude)).toBeCloseTo(2.2945, 3);
    expect(photos.find((p) => p.title === "Scan")!.latitude).toBeNull();
  });

  test("moving the map of a photo that already has a location asks first", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await page.locator('img[alt="Exif paris"]').locator("..").click();
    const field = page.getByPlaceholder("e.g. 35.6895, 139.6917");
    await expect(field).toHaveValue("48.8584, 2.2945");
    const canvas = page.locator(".mapboxgl-canvas");
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(2000); // the mini map settles
    const drag = async () => {
      const box = (await canvas.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 90, box.y + box.height / 2 - 40, { steps: 10 });
      await page.mouse.up();
    };
    const ask = page.getByText("Move this photo's location here?");

    await drag();
    await expect(ask).toBeVisible();
    await expect(field).toHaveValue("48.8584, 2.2945"); // nothing changes until confirmed
    await page.getByRole("button", { name: "Keep", exact: true }).click();
    await expect(ask).toBeHidden();
    await expect(field).toHaveValue("48.8584, 2.2945");

    // Zooming keeps the pin on the spot, so it doesn't ask.
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(1500);
    await expect(ask).toBeHidden();
    await expect(field).toHaveValue("48.8584, 2.2945");

    await drag();
    await page.getByRole("button", { name: "Move here" }).click();
    await expect(ask).toBeHidden();
    await expect(field).not.toHaveValue("48.8584, 2.2945");
    // Once moved here, it moves without asking again.
    const moved = await field.inputValue();
    await drag();
    await expect(field).not.toHaveValue(moved);
    await expect(ask).toBeHidden();
  });

  test("editing a photo has no close button; closing the window asks first and defaults to keeping them", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await page.locator('img[alt="Exif paris"]').locator("..").click();
    const upload = page.getByRole("dialog", { name: "Upload photos" });
    await expect(upload.getByLabel("Title")).toHaveValue("Exif paris");
    await expect(upload.getByRole("button", { name: "Close" })).toHaveCount(0);
    await page.keyboard.press("Escape"); // back to all photos, not closed
    await expect(upload.getByRole("button", { name: "Close" })).toBeVisible();

    await upload.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("heading", { name: "Close without uploading?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator('img[alt="Exif paris"]')).toBeVisible();
    await upload.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(upload).toHaveCount(0);
  });

  test("location is read from WebP, PNG and XMP-only photos", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["webp-gps.webp", "png-gps.png", "xmp-gps.jpg"].map((f) => path.join(IMAGES, f)));
    for (const name of ["Webp gps", "Png gps", "Xmp gps"]) await expect(page.locator(`img[alt="${name}"]`)).toBeVisible();
    await expect(page.getByText(/missing location/)).toHaveCount(0);
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const photos = await ownerPhotos();
    const expected = {
      "Webp gps": { lat: 54.6872, lng: 25.2797, camera: "FUJIFILM X-T5", ext: ".webp" },
      "Png gps": { lat: 54.8985, lng: 23.9036, camera: "Apple iPhone 15 Pro", ext: ".png" },
      "Xmp gps": { lat: 55.707, lng: 21.135, camera: "SONY ILCE-7M4", ext: ".jpg" },
    };
    for (const [title, want] of Object.entries(expected)) {
      const saved = photos.find((p) => p.title === title)!;
      expect(saved, title).toBeTruthy();
      expect(Math.abs(Number(saved.latitude) - want.lat), title).toBeLessThan(1e-3);
      expect(Math.abs(Number(saved.longitude) - want.lng), title).toBeLessThan(1e-3);
      expect(saved.camera, title).toBe(want.camera);
      expect(String(saved.r2_key), title).toMatch(new RegExp(`\\${want.ext}$`));
    }
  });

  test("RAW, HEIC and TIFF photos are converted to JPEG and keep their camera data", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["canon-r6.dng", "canon-r5.cr3", "iphone.heic", "scan.tiff"].map((f) => path.join(IMAGES, f)));
    // HEIC needs the WebAssembly decoder in Chrome, so allow it time to load.
    for (const name of ["Canon r6", "Canon r5", "Iphone", "Scan"]) await expect(page.locator(`img[alt="${name}"]`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click(); // the TIFF scan has no location
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 30_000 });

    const photos = await ownerPhotos();
    const byTitle = (title: string) => photos.find((p) => p.title === title)!;

    // DNG: preview turned upright (camera held sideways), all settings kept.
    expect(byTitle("Canon r6")).toMatchObject({
      camera: "Canon EOS R6",
      lens: "RF 24-70mm F2.8 L IS USM",
      aperture: "2.8",
      shutter_speed: "1/250",
      iso: "400",
      width: 1200,
      height: 1800,
    });
    expect(Math.abs(Number(byTitle("Canon r6").latitude) - 55.3036)).toBeLessThan(1e-3);
    expect(String(byTitle("Canon r6").taken_at)).toMatch(/^2025-08-15T/);

    // CR3: Canon's own metadata boxes.
    expect(byTitle("Canon r5")).toMatchObject({ camera: "Canon EOS R5", iso: "400", width: 1800, height: 1200 });
    expect(Math.abs(Number(byTitle("Canon r5").longitude) - 24.9343)).toBeLessThan(1e-3);

    // New cameras and lenses went into the camera bag automatically.
    const bag = await ownerSettings();
    expect(bag.cameras).toEqual(expect.arrayContaining(["Canon EOS R50", "Canon EOS R6", "Canon EOS R5"]));
    expect(bag.lenses).toContain("RF 24-70mm F2.8 L IS USM");

    // HEIC (iPhone) and TIFF: decoded and saved as JPEG.
    expect(Math.abs(Number(byTitle("Iphone").latitude) - 48.8584)).toBeLessThan(1e-3);
    expect(byTitle("Iphone")).toMatchObject({ camera: "Canon EOS R50", width: 600, height: 400 });
    expect(byTitle("Scan").latitude).toBeNull();

    for (const title of ["Canon r6", "Canon r5", "Iphone", "Scan"]) {
      const key = String(byTitle(title).r2_key);
      expect(key, title).toMatch(/\.jpg$/);
      const stored = new Uint8Array(await (await fetch(`${MOCK_R2}/photo-storage/${key}`)).arrayBuffer());
      expect([stored[0], stored[1], stored[2]], title).toEqual([0xff, 0xd8, 0xff]); // a real JPEG
    }
  });

  test("a file that isn't a photo is explained and not uploaded", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    const message = new Promise<string>((resolve) => page.once("dialog", (d) => { resolve(d.message()); d.accept(); }));
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "broken.nef"));
    expect(await message).toMatch(/broken\.nef: .*couldn't be opened/);
    await expect(page.getByText("Drop photos here")).toBeVisible();
  });

  /** Fills the owner's account (11 photos in the fixtures) up to `total` photos. */
  const fillTo = (total: number, from = 0) =>
    seedRows(
      "photos",
      Array.from({ length: total - 11 - from }, (_, n) => {
        const i = from + n;
        return {
          id: `fill-${i}`,
          user_id: OWNER.id,
          title: `Filler ${i}`,
          file_name: "f.jpg",
          file_size: 1000,
          r2_key: `photos/${OWNER.id}/fill-${i}.jpg`,
          public_url: "http://127.0.0.1:54329/images/arch-landscape.jpg",
          collection_slug: "lisbon",
          created_at: "2026-01-01T00:00:00Z",
        };
      }),
    );

  test("the free plan's photo limit blocks uploads and offers an upgrade", async ({ page }) => {
    await fillTo(99);
    await page.goto("/collections");
    await openProfileMenu(page);
    await expect(page.getByText("99 / 100 photos")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    // Meanwhile the last free spot is taken (another device): the server still says no.
    await fillTo(100, 99 - 11);
    await page.getByRole("button", { name: /Upload All/ }).click();

    await expect(page.getByText(/limit is 100 photos/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Upgrade" }).last()).toBeVisible();
    expect(await ownerPhotos()).toHaveLength(100);
    expect((await mockState()).objects).toHaveLength(0); // nothing was stored
  });

  test("the upload window explains how to keep a photo's location, for the device in use", async ({ page, browser, baseURL }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.getByRole("button", { name: "How to keep the location" }).click();
    const help = page.getByRole("dialog", { name: "Keep the location in your photos" });
    await expect(help).toBeVisible();
    await expect(help.getByRole("tab", { name: "Computer" })).toHaveAttribute("aria-selected", "true");
    await help.getByRole("tab", { name: "iPhone" }).click();
    await expect(help).toContainText("tap Options at the top of the photo picker and turn on Location");
    await help.getByRole("button", { name: "Got it" }).click();
    await expect(help).toHaveCount(0);
    // The photos window is still open, with nothing added.
    await expect(page.getByRole("button", { name: "Choose photos to upload" })).toBeVisible();

    // A photo without a location points to the same help.
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await page.getByRole("button", { name: "No location? How to keep it" }).click();
    await expect(help).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Upload photos" })).toBeVisible();

    // On an iPhone, the step people miss is shown straight away.
    const phone = await newContext(browser, {
      ...PHONE,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    await loginAs(phone, baseURL!);
    const phonePage = await phone.newPage();
    await phonePage.goto("/collections");
    await phonePage.getByRole("button", { name: "Upload photos" }).click();
    await expect(phonePage.getByText("iPhone: in the photo picker, tap Options at the top and turn on Location.")).toBeVisible();
    await phonePage.getByRole("button", { name: "How to keep the location" }).click();
    await expect(phonePage.getByRole("tab", { name: "iPhone" })).toHaveAttribute("aria-selected", "true");
    await phone.close();
  });

  test("one upload window takes up to 500 photos at a time", async ({ page }) => {
    test.setTimeout(180_000);
    await setPlan(OWNER.id, "pro");
    let message = "";
    page.on("dialog", async (dialog) => {
      message = dialog.message();
      await dialog.accept();
    });
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    const photo = readFileSync(path.join(IMAGES, "arch-landscape.jpg"));
    await page.locator('input[type="file"]').setInputFiles(
      Array.from({ length: 503 }, (_, i) => ({ name: `IMG_${i}.jpg`, mimeType: "image/jpeg", buffer: photo })),
    );
    await expect.poll(() => message).toContain("This window takes up to 500 photos at a time, so only the first 500 of the 503 you chose were added.");
    await expect(page.getByText("500 photos", { exact: true })).toBeVisible({ timeout: 150_000 });
    // Full: "Add more" says so instead of opening the picker.
    message = "";
    await page.getByRole("button", { name: "Add more photos" }).click();
    await expect.poll(() => message).toContain("Upload these first, then add the next ones.");
  });

  test("only as many photos as the plan has room for can be added", async ({ page }) => {
    await fillTo(98);
    const asked: string[] = [];
    page.on("dialog", async (dialog) => {
      asked.push(dialog.message());
      await dialog.dismiss();
    });
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["exif-paris.jpg", "arch-landscape.jpg", "land-portrait.jpg"].map((f) => path.join(IMAGES, f)));
    await expect.poll(() => asked.join()).toContain("The Free plan has room for 2 more photos, so only the first 2 of the 3 you chose were added.");
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(2, { timeout: 15_000 });
    await expect(page.getByText("2 photos", { exact: true })).toBeVisible();

    // Full now: "Add more" says so instead of opening the picker, and can show the plans.
    page.removeAllListeners("dialog");
    page.once("dialog", async (dialog) => {
      asked.push(dialog.message());
      await dialog.accept();
    });
    await page.getByRole("button", { name: "Add more photos" }).click();
    await expect.poll(() => asked.at(-1)).toContain("These photos fill the Free plan's 100 photos.");
    await expect(page.getByText(/Pro and Ultra are coming soon/)).toBeVisible();
  });

  test("a full plan's upload window says so instead of opening the photo picker", async ({ page }) => {
    await fillTo(100);
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    let asked = "";
    page.once("dialog", async (dialog) => {
      asked = dialog.message();
      await dialog.dismiss();
    });
    const picker = page.waitForEvent("filechooser", { timeout: 2_000 }).then(() => true, () => false);
    await page.getByRole("button", { name: "Choose photos to upload" }).click();
    await expect.poll(() => asked).toContain("You've used all 100 photos on the Free plan.");
    expect(await picker).toBe(false);
    // Photos dropped or chosen anyway are not added.
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  });

  test("paid plans say Coming soon until payments are set up", async ({ page }) => {
    await page.goto("/collections");
    await openProfileMenu(page);
    await page.getByRole("menuitem", { name: "Upgrade" }).click();
    await expect(page.getByText(/Pro and Ultra are coming soon/)).toBeVisible();
    const soon = page.getByRole("button", { name: "Coming soon" });
    await expect(soon).toHaveCount(2);
    await expect(soon.first()).toBeDisabled();
    await expect(page.getByRole("button", { name: /Upgrade to/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(/Pro and Ultra are coming soon/)).toHaveCount(0);
  });

  test("rename a collection keeps its photos together", async ({ page }) => {
    await page.goto("/collections");
    await settle(page);
    const card = page.locator('a[href="/collections/lisbon"]').first().locator("..");
    await card.hover();
    await card.getByTitle("Edit collection name").click();
    await card.locator('input[type="text"]').fill("Lisboa 2026");
    await card.locator('input[type="text"]').press("Enter");

    await expect(page.getByRole("heading", { name: "Lisboa 2026" })).toBeVisible();
    const state = await mockState();
    expect(state.collections.filter((c) => c.slug === "lisbon")).toHaveLength(0);
    expect(state.collections.find((c) => c.slug === "lisboa-2026")).toMatchObject({ title: "Lisboa 2026" });
    expect(state.photos.filter((p) => p.collection_slug === "lisboa-2026")).toHaveLength(3);
  });

  test("rename a photo-only collection creates its row", async ({ page }) => {
    // Collections named only on photos come from before migration 20261211 (which gives them rows).
    // Their new row counts toward the plan's collections, so this over-the-limit free account needs Pro.
    await setPlan(OWNER.id, "pro");
    await page.goto("/collections");
    await settle(page);
    const card = page.locator('a[href="/collections/travels"]').first().locator("..");
    await card.hover();
    await card.getByTitle("Edit collection name").click();
    await card.locator('input[type="text"]').fill("Road Trips");
    await card.locator('input[type="text"]').press("Enter");
    await expect(page.getByRole("heading", { name: "Road Trips" })).toBeVisible();
    const state = await mockState();
    expect(state.collections.find((c) => c.slug === "road-trips")).toMatchObject({ title: "Road Trips", user_id: OWNER.id });
    expect(state.photos.filter((p) => p.collection_slug === "road-trips")).toHaveLength(2);
  });

  test("renaming onto an existing name is refused", async ({ page }) => {
    await page.goto("/collections");
    await settle(page);
    const card = page.locator('a[href="/collections/lisbon"]').first().locator("..");
    await card.hover();
    await card.getByTitle("Edit collection name").click();
    await card.locator('input[type="text"]').fill("Tokyo");
    await card.locator('input[type="text"]').press("Enter");
    await expect(card.getByText("A collection with this name already exists")).toBeVisible();
  });

  test("create a collection, including non-English names", async ({ page }) => {
    await setPlan(OWNER.id, "pro"); // room for new collections (free has 3, and this account already has more)
    await page.goto("/collections");
    await page.getByRole("button", { name: "New collection" }).click();
    await page.getByPlaceholder("e.g. Architecture 2026").fill("Vilnius Senamiestis");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Vilnius Senamiestis" })).toBeVisible();
    expect((await mockState()).collections.find((c) => c.slug === "vilnius-senamiestis")).toBeTruthy();

    await page.getByRole("button", { name: "New collection" }).click();
    await page.getByPlaceholder("e.g. Architecture 2026").fill("Lisbon");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("A collection with this name already exists")).toBeVisible();
  });

  test("the free plan has room for 3 collections besides Unsorted; existing ones keep working", async ({ page }) => {
    // This free account already has 5 (Empty, Iceland, Lisbon, Tokyo, Travels): it keeps them.
    const limit = /Collection limit reached: the FREE plan has room for 3 collections besides Unsorted/;
    await page.goto("/collections");
    await page.getByRole("button", { name: "New collection" }).click();
    await page.getByPlaceholder("e.g. Architecture 2026").fill("Vilnius");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(limit)).toBeVisible();
    expect((await mockState()).collections.find((c) => c.slug === "vilnius")).toBeUndefined();

    // Moving a photo to a new collection is refused; to an existing one (or Unsorted) still works.
    const move = (collectionSlug: string) => page.request.patch("/api/photos/p01", { data: { title: "Alfama Rooftops", collectionSlug } });
    const refused = await move("Brand New");
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error).toMatch(limit);
    expect((await move("Tokyo")).status()).toBe(200);
    expect((await move("Unsorted")).status()).toBe(200);

    // An upload into a new collection is stopped before the file is sent, with Upgrade offered.
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    const dialog = page.getByRole("dialog", { name: "Upload photos" });
    await expect(dialog.locator('img[alt="Arch landscape"]')).toBeVisible({ timeout: 15_000 });
    await page.locator("#upload-batch-collection").fill("Summer");
    await page.getByRole("listbox", { name: "Collections" }).getByRole("option", { name: "New collection “Summer”" }).click();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(dialog.getByText(limit).first()).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole("button", { name: "Upgrade" }).first()).toBeVisible();
    expect((await mockState()).objects).toHaveLength(0); // nothing was uploaded

    // On Pro there's room.
    await setPlan(OWNER.id, "pro");
    expect((await move("Brand New")).status()).toBe(200);
    expect((await mockState()).collections.find((c) => c.slug === "brand-new")).toMatchObject({ title: "Brand New" });
  });

  test("sort collections", async ({ page }) => {
    await page.goto("/collections");
    const titles = () => page.locator("h3").allInnerTexts();
    await page.locator("select").first().selectOption("title");
    expect(await titles()).toEqual(["Empty", "Iceland", "Lisbon", "Tokyo", "Travels"]);
    await page.locator("select").first().selectOption("photoCount");
    expect((await titles()).slice(-1)).toEqual(["Empty"]);
    await page.locator("select").first().selectOption("recency");
    expect(await titles()).toEqual(["Travels", "Tokyo", "Iceland", "Lisbon", "Empty"]);
  });

  test("sort photos inside a collection", async ({ page }) => {
    await page.goto("/collections/iceland");
    const ids = () => page.locator("[data-image-card]").evaluateAll((els) => els.map((e) => e.id));
    expect(await ids()).toEqual(["p06", "p05", "p04"]); // newest first

    await page.getByLabel("Sort").selectOption("oldest");
    await expect(page).toHaveURL(/sort=oldest/);
    await expect.poll(ids).toEqual(["p04", "p05", "p06"]);

    await page.getByLabel("Sort").selectOption("title");
    await expect(page).toHaveURL(/sort=title/);
    await expect.poll(ids).toEqual(["p06", "p04", "p05"]); // Akureyri, Harpa, Reynisfjara

    await page.goto("/collections/lisbon?sort=camera");
    expect((await ids()).at(-1)).toBe("p03"); // no camera -> last
  });

  test("editing a photo keeps its original date taken", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p04"]').click();
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    const local = new Date("2026-03-01T12:00:00Z");
    const pad = (n: number) => String(n).padStart(2, "0");
    await expect(page.locator('input[type="datetime-local"]')).toHaveValue(
      `2026-03-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`,
    );
    await page.locator("input[type=text]").first().fill("Harpa Concert Hall");
    await page.getByRole("button", { name: /Save Parameters/ }).click();
    await expect(page.getByText("Edit Photo Parameters")).toBeHidden();

    const p04 = (await mockState()).photos.find((p) => p.id === "p04")!;
    expect(p04.title).toBe("Harpa Concert Hall");
    expect(Date.parse(String(p04.taken_at))).toBe(Date.parse("2026-03-01T12:00:00Z"));
    expect(p04.camera).toBe("Canon EOS R50");
    expect(p04.lens).toBe("RF-S 18-45mm");
  });

  test("viewer leaves out camera data a photo doesn't have, never shows made-up values or Unknown", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p05"]').click();
    await expect(page.getByRole("heading", { name: "Reynisfjara" })).toBeVisible();
    await expect(page.getByText("ƒ/1.8")).toHaveCount(0);
    await expect(page.getByText("1/1000s")).toHaveCount(0);
    await expect(page.getByText("Unknown")).toHaveCount(0);
    const details = page.locator("[data-viewer-details] dl dt");
    for (const missing of ["Camera", "Lens", "Focal Length", "Aperture", "Shutter Speed", "ISO"]) {
      await expect(details.filter({ hasText: new RegExp(`^${missing}$`) })).toHaveCount(0);
    }
  });

  test("deleting a photo removes it and frees its storage", async ({ page }) => {
    const before = Number((await ownerRow()).storage_used);
    await page.goto("/collections/iceland");
    await page.locator('[id="p05"]').click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete this photo?" });
    await confirm.getByRole("button", { name: "Keep it" }).click();
    await expect(confirm).toHaveCount(0);
    expect((await mockState()).photos.find((p) => p.id === "p05")).toBeTruthy();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await confirm.getByRole("button", { name: "Delete photo" }).click();
    await expect(page.locator('[id="p05"]')).toHaveCount(0);
    expect((await mockState()).photos.find((p) => p.id === "p05")).toBeUndefined();
    expect(Number((await ownerRow()).storage_used)).toBe(before - 42000);
  });

  test("on a phone, deleting a photo asks in a pop-up in the middle of the screen", async ({ browser, baseURL }) => {
    const context = await newContext(browser, PHONE);
    await loginAs(context, baseURL!);
    const page = await context.newPage();
    await page.goto("/collections/lisbon");
    await page.locator('[id="p01"]').click();
    const del = page.getByRole("button", { name: "Delete", exact: true });
    await del.tap();
    const question = page.getByRole("alertdialog", { name: "Delete this photo?" });
    await expect(question).toBeVisible();
    const box = (await question.boundingBox())!;
    const screen = page.viewportSize()!;
    expect(box.y).toBeGreaterThan(0);
    expect(box.y + box.height).toBeLessThan(screen.height);
    expect(Math.abs(box.y + box.height / 2 - screen.height / 2)).toBeLessThan(screen.height * 0.1);
    // The keyboard stays in the question; Escape puts it away and goes back to Delete.
    await expect(question.getByRole("button", { name: "Keep it" })).toBeFocused();
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      expect(await question.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Alfama Rooftops" })).toBeVisible(); // still on the photo
    await expect(del).toBeFocused();
    await context.close();
  });

  test("a profile picture from an unexpected host falls back to the initial", async ({ page, context, baseURL }) => {
    await loginAs(context, baseURL!, { ...OWNER, avatar_url: "https://images.example.com/me.png" });
    await page.goto("/collections");
    const button = page.getByRole("button", { name: `Account menu for ${OWNER.full_name}` });
    await expect(button).toBeVisible();
    await expect(button.locator("img")).toHaveCount(0);
    await expect(button).toContainText(OWNER.full_name[0]);
  });

  test("sign out returns to the sign-in card", async ({ page }) => {
    await page.goto("/collections");
    await openProfileMenu(page);
    await page.getByRole("menuitem", { name: /Sign out/ }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Test User/ })).toHaveCount(0);
  });

  test("after saving an edit, the photo stays open, even when its new date moves it in the list", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p04"]').click(); // Harpa, the oldest: last in "newest first"
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await page.locator("#edit-date").fill("2026-03-09T09:30"); // now the newest: first in the list
    await page.getByRole("button", { name: /Save Parameters/ }).click();

    await expect(page.getByText("Edit Photo Parameters")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Harpa" })).toBeVisible();
    await expect(page.locator("[data-taken]")).toContainText("2026");
    await expect(page).toHaveURL(/\/collections\/iceland\?photo=p04$/);
    await expect.poll(() => page.locator("[data-image-card]").evaluateAll((els) => els.map((e) => e.id))).toEqual(["p04", "p06", "p05"]);
    await expect(page.getByRole("heading", { name: "Harpa" })).toBeVisible();

    // Moved to another collection: that collection opens, still showing the photo.
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await page.locator("#edit-collection").selectOption("lisbon");
    await page.getByRole("button", { name: /Save Parameters/ }).click();
    await expect(page).toHaveURL(/\/collections\/lisbon\?photo=p04$/);
    await expect(page.getByRole("heading", { name: "Harpa" })).toBeVisible();
  });

  test("cancelled edits are forgotten when the photo is reopened", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p04"]').click();
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await page.locator("input[type=text]").first().fill("Unsaved change");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Harpa" })).toBeHidden();
    await page.locator('[id="p04"]').click();
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await expect(page.locator("input[type=text]").first()).toHaveValue("Harpa");
  });

  test("unsupported files are skipped with an explanation", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    let alertText = "";
    page.once("dialog", async (dialog) => {
      alertText = dialog.message();
      await dialog.accept();
    });
    await page.locator('input[type="file"]').setInputFiles([
      { name: "phone.heic", mimeType: "image/heic", buffer: Buffer.from("not really heic") },
      { name: "arch-landscape.jpg", mimeType: "image/jpeg", buffer: readFileSync(path.join(IMAGES, "arch-landscape.jpg")) },
    ]);
    await expect.poll(() => alertText).toContain("phone.heic");
    await expect(page.locator('img[alt="Arch landscape"]')).toBeVisible();
    await expect(page.locator('img[alt="phone"]')).toHaveCount(0);
  });

  test("a link to one photo scrolls to it, even on a full page load", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 }); // one column: the last photo starts off screen
    await page.goto("/collections/lisbon");
    const last = await page.locator("[data-image-card]").last().getAttribute("id");
    await page.goto("about:blank");
    await page.goto(`/collections/lisbon#${last}`);
    await expect(page.locator(`[id="${last}"]`)).toBeInViewport({ timeout: 5_000 });
  });

  test("the whole sort control opens its menu, and sorting is instant", async ({ page }) => {
    await page.goto("/collections/iceland");
    const pill = page.getByLabel("Sort").locator("..");
    const [pillBox, selectBox] = [await pill.boundingBox(), await page.getByLabel("Sort").boundingBox()];
    // The (invisible) menu covers the entire pill, including the "Sort:" label and icons.
    expect(selectBox!.width).toBeGreaterThanOrEqual(pillBox!.width - 2); // inside its 1px border
    expect(selectBox!.height).toBeGreaterThanOrEqual(pillBox!.height - 2);
    expect(Math.abs(selectBox!.x - pillBox!.x)).toBeLessThanOrEqual(1);
    let navigations = 0;
    page.on("request", (r) => { if (r.isNavigationRequest() || r.url().includes("_rsc")) navigations++; });
    await page.getByLabel("Sort").selectOption("title");
    await expect(page).toHaveURL(/sort=title/);
    await expect(page.locator("[data-image-card]").first()).toHaveAttribute("id", "p06");
    expect(navigations).toBe(0); // sorted in the browser, no server round trip
  });

  test("map pin opens its collection at that photo", async ({ page }) => {
    await page.goto("/");
    const pin = page.locator(".mapboxgl-marker img").first();
    await expect(pin).toBeVisible();
    await page.waitForTimeout(1500);
    await pin.click();
    await expect(page).toHaveURL(/\/collections\/[a-z-]+\?photo=.+/);
    await expect(page.getByRole("dialog")).toBeVisible(); // the photo opens in the viewer
  });
});

test.describe("header and settings", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!);
  });

  test("Upload has its own button; the menu offers Settings instead", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await expect(page.getByText("Drop photos here")).toBeVisible();

    await page.goto("/collections");
    await openProfileMenu(page);
    await expect(page.getByRole("menuitem", { name: "Upload" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: /Settings/ }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Settings, back to the map/ })).toBeVisible();
  });

  test("on the smallest phones the Settings section names don't run into each other", async ({ browser, baseURL }) => {
    for (const width of [320, 340, 360, 375, 390]) {
      const context = await newContext(browser, { viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
      await loginAs(context, baseURL!);
      const page = await context.newPage();
      await page.goto("/settings");
      const nav = page.getByRole("navigation", { name: "Settings sections" });
      await expect(nav).toBeVisible();
      const boxes = await nav.locator("li span.text-balance").evaluateAll((spans) =>
        spans.map((span) => {
          const range = document.createRange();
          range.selectNodeContents(span);
          const rects = [...range.getClientRects()];
          return { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)) };
        }),
      );
      expect(boxes).toHaveLength(6);
      // A visible gap between neighbours, not just "not overlapping".
      for (let i = 1; i < boxes.length; i++) expect(boxes[i].left - boxes[i - 1].right, `gap before label ${i + 1} at ${width}px`).toBeGreaterThanOrEqual(2);
      await context.close();
    }
  });

  test("on phones the Settings sections stay at the top of the screen while scrolling", async ({ browser, baseURL }) => {
    const context = await newContext(browser, PHONE);
    await loginAs(context, baseURL!);
    const page = await context.newPage();
    await page.goto("/settings");
    const navs = page.getByRole("navigation", { name: "Settings sections" });
    await expect(navs).toHaveCount(1); // the row above the sections
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(navs).toHaveCount(2);
    const bar = navs.nth(1);
    await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0);
    await bar.getByRole("link", { name: "Map" }).tap();
    await expect(page.locator("#map-title")).toBeInViewport();
    await expect(bar).toContainText("Map");
    const barHeight = (await bar.boundingBox())!.height;
    await expect.poll(async () => (await page.locator("#map-title").boundingBox())!.y).toBeGreaterThan(barHeight); // not under the bar
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toContainText("Plan & account");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(navs).toHaveCount(1); // back at the top, the row shows instead
    await context.close();
  });

  test("theme and font are saved and used on every page", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("radio", { name: /Dark/ }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await saved(page);
    await page.getByRole("radio", { name: /Typewriter/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-font", "typewriter");
    await saved(page);
    expect(await ownerSettings()).toMatchObject({ theme: "dark", font: "typewriter" });

    await page.goto("/collections/lisbon");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("html")).toHaveAttribute("data-font", "typewriter");

    // System follows the device, also while the page is open.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings");
    await page.getByRole("radio", { name: /System/ }).click();
    await saved(page);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  });

  test("display name and profile photo show in the header", async ({ page }) => {
    await page.goto("/settings");
    await page.getByLabel("Display name").fill("Justė K.");
    await page.getByLabel("Display name").press("Enter");
    await saved(page);
    await expect(page.getByRole("button", { name: "Account menu for Justė K." })).toBeVisible();

    await page.getByLabel("Profile photo file").setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await saved(page);
    const avatar = page.getByRole("button", { name: /Account menu/ }).locator("img");
    await expect(avatar).toHaveAttribute("src", new RegExp(`/avatars/${OWNER.id}/`));
    const key = (await ownerSettings()).avatar_key!;
    expect((await mockState()).objects).toContain(`photo-storage/${key}`);
    await expect.poll(() => avatar.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(400); // square, from 600x400

    await page.getByRole("button", { name: "Remove photo" }).click();
    await saved(page);
    await expect(avatar).toHaveCount(0);
    expect((await mockState()).objects).not.toContain(`photo-storage/${key}`);
  });

  test("cameras saved at the same moment all end up in the camera bag", async ({ page }) => {
    await page.goto("/collections");
    // Photos are uploaded a few at a time, so their cameras arrive together.
    const photos = [["p01", "lisbon"], ["p02", "lisbon"], ["p03", "lisbon"], ["p04", "iceland"], ["p05", "iceland"], ["p06", "iceland"]];
    const responses = await Promise.all(
      photos.map(([id, collectionSlug], i) =>
        page.request.patch(`/api/photos/${id}`, { data: { title: `Photo ${i}`, collectionSlug, camera: `Test Camera ${i}`, lens: `Test Lens ${i}` } }),
      ),
    );
    for (const response of responses) expect(response.status()).toBe(200);
    const bag = await ownerSettings();
    expect(bag.cameras).toEqual(expect.arrayContaining(photos.map((_, i) => `Test Camera ${i}`)));
    expect(bag.lenses).toEqual(expect.arrayContaining(photos.map((_, i) => `Test Lens ${i}`)));
  });

  test("the camera bag is edited in Settings and offered in the photo editor", async ({ page }) => {
    await page.goto("/settings");
    const cameras = page.getByRole("list", { name: "Cameras" });
    await expect(cameras.getByText("Canon EOS R50")).toBeVisible(); // from the photos already uploaded
    await page.getByRole("textbox", { name: /Cameras/ }).fill("Leica Q3");
    await page.getByRole("button", { name: "Add camera" }).click();
    await saved(page);
    await page.getByRole("button", { name: "Remove RF-S 18-45mm" }).click();
    await saved(page);
    expect(await ownerSettings()).toMatchObject({ cameras: ["Canon EOS R50", "Leica Q3"], lenses: ["RF 50mm F1.8 STM"] });

    await page.goto("/collections/iceland");
    await page.locator('[id="p05"]').click();
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    const options = await page.locator("#edit-camera option").allTextContents();
    expect(options).toEqual(expect.arrayContaining(["Canon EOS R50", "Leica Q3"]));
    expect(options.join()).not.toContain("Sony A7 IV"); // no made-up sample cameras

    // A camera typed while editing joins the bag when the photo is saved.
    await page.locator("#edit-camera").selectOption("__add_new__");
    await page.locator("#edit-camera").fill("Ricoh GR III");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: /Save Parameters/ }).click();
    await expect(page.getByText("Edit Photo Parameters")).toBeHidden();
    expect((await ownerSettings()).cameras).toContain("Ricoh GR III");
  });

  test("uploads go to the default collection from Settings", async ({ page }) => {
    await page.goto("/settings");
    await page.getByLabel("Default collection").selectOption("iceland");
    await saved(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await page.locator('img[alt="Arch landscape"]').locator("..").click();
    await expect(page.getByText("Goes to Iceland with the others")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("#upload-batch-collection")).toHaveValue("Iceland");
  });

  test("photo files lose their GPS location, the map keeps it", async ({ page }) => {
    const storedGps = async (title: string) => {
      const photo = (await ownerPhotos()).find((p) => p.title === title)!;
      const bytes = Buffer.from(await (await fetch(`${MOCK_R2}/photo-storage/${photo.r2_key}`)).arrayBuffer());
      const tags = await exifr.parse(bytes, { gps: true });
      return { db: photo.latitude, file: tags?.latitude, camera: tags?.Model };
    };
    const upload = async (title: string) => {
      await page.goto("/collections");
      await page.getByRole("button", { name: "Upload photos" }).click();
      await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
      await page.locator('img[alt="Exif paris"]').locator("..").click();
      await page.locator("#upload-title").fill(title);
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("button", { name: /Upload All/ }).click();
      await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });
    };

    await upload("Private");
    expect(await storedGps("Private")).toEqual({ db: 48.8584, file: undefined, camera: "Canon EOS R50" });

    await page.goto("/settings");
    await page.getByRole("switch", { name: /Remove location/ }).click();
    await saved(page);
    await upload("Shared");
    const shared = await storedGps("Shared");
    expect(shared.file).toBeCloseTo(48.8584, 3);
  });

  test("when photo storage can't be reached: small photos fall back, big ones explain why", async ({ page }) => {
    // Block direct uploads to storage, like a blocker extension or wrong CORS settings.
    await page.route(`${MOCK_R2}/**`, (route) => (route.request().method() === "PUT" ? route.abort() : route.continue()));
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles([
      { name: "arch-landscape.jpg", mimeType: "image/jpeg", buffer: readFileSync(path.join(IMAGES, "arch-landscape.jpg")) },
      { name: "big-photo.jpg", mimeType: "image/jpeg", buffer: bigJpeg() },
    ]);
    await expect(page.locator('img[alt="Big photo"]')).toBeVisible();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();

    await expect(page.getByText(/Couldn't reach photo storage/)).toBeVisible({ timeout: 15_000 });
    expect((await ownerPhotos()).some((p) => p.title === "Arch landscape")).toBe(true); // went through the server
    expect((await ownerPhotos()).some((p) => p.title === "Big photo")).toBe(false);
    await expect(page.getByRole("button", { name: /Upload All/ })).toContainText("Try again");
  });
});

test.describe("privacy between users", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!, OTHER_USER);
  });

  test("another user sees none of the owner's photos or collections", async ({ page }) => {
    await page.goto("/collections");
    await expect(page.getByRole("button", { name: "New collection" })).toBeVisible();
    await expect(page.locator("h3")).toHaveCount(0);
    await openProfileMenu(page, OTHER_USER.full_name);
    await expect(page.getByText("0 / 100 photos")).toBeVisible();

    await page.goto("/collections/lisbon");
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();

    await page.goto("/");
    await page.locator(".mapboxgl-canvas").waitFor();
    await page.waitForTimeout(1500);
    await expect(page.locator(".mapboxgl-marker")).toHaveCount(0);
  });

  test("another user cannot edit, delete or rename the owner's things", async ({ page }) => {
    expect((await page.request.patch("/api/photos/p01", { data: { title: "hacked" } })).status()).toBe(404);
    expect((await page.request.delete("/api/photos/p01")).status()).toBe(404);
    expect((await page.request.patch("/api/collections/lisbon", { data: { newTitle: "Hacked" } })).status()).toBe(404);
    expect((await page.request.get("/api/collections/lisbon/download")).status()).toBe(404);
    const state = await mockState();
    expect(state.photos.find((p) => p.id === "p01")).toMatchObject({ title: "Alfama Rooftops" });
    expect(state.collections.find((c) => c.slug === "lisbon")).toMatchObject({ title: "Lisbon" });
  });
});

test.describe("upload API safety", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!);
  });

  test("cannot commit, and so cannot delete, another user's file", async ({ page }) => {
    const victimKeys = [`photos/${OTHER_USER.id}/victim.jpg`, `uploads/${OTHER_USER.id}/victim.jpg`];
    for (const key of victimKeys) await putR2Object(key, "victim-bytes");
    for (const r2Key of [
      ...victimKeys,
      `uploads/${OWNER.id}/../${OTHER_USER.id}/victim.jpg`,
      `photos/${OWNER.id}/already-saved.jpg`, // saved photos can't be re-committed either
    ]) {
      const res = await page.request.post("/api/upload/commit", { data: { r2Key, title: "" } });
      expect(res.status()).toBe(400);
    }
    for (const key of victimKeys) expect(await r2ObjectExists(key)).toBe(true);
  });

  test("commit moves the file out of uploads/, uses its real size and is safe to repeat", async ({ page }) => {
    const pending = `uploads/${OWNER.id}/manual.jpg`;
    const saved = `photos/${OWNER.id}/manual.jpg`;
    await putR2Object(pending, jpegBytes(20));
    const body = { r2Key: pending, fileName: "manual.jpg", title: "Manual", fileSize: 1, publicUrl: "https://evil.example/x.jpg" };

    const first = await page.request.post("/api/upload/commit", { data: body });
    expect(first.status()).toBe(200);
    const photo = (await first.json()).photo;
    expect(photo.file_size).toBe(20);
    expect(photo.r2_key).toBe(saved);
    expect(photo.public_url).toBe(`http://127.0.0.1:54331/photo-storage/${saved}`);
    expect(await r2ObjectExists(saved)).toBe(true);
    expect(await r2ObjectExists(pending)).toBe(false);

    const again = await page.request.post("/api/upload/commit", { data: body });
    expect(again.status()).toBe(200);
    expect((await again.json()).photo.id).toBe(photo.id);
    expect(await r2ObjectExists(saved)).toBe(true);
    expect((await ownerPhotos()).filter((p) => p.r2_key === saved)).toHaveLength(1);
  });

  test("a file that isn't really a photo is refused, whatever its name and type say", async ({ page }) => {
    // Direct upload: named .jpg and stored as image/jpeg, but not a JPEG inside.
    const pending = `uploads/${OWNER.id}/fake.jpg`;
    await putR2Object(pending, "<html><script>alert(1)</script></html>");
    const res = await page.request.post("/api/upload/commit", { data: { r2Key: pending, title: "Fake" } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toMatch(/isn't a JPG, PNG, WEBP, AVIF or GIF photo/);
    expect(await r2ObjectExists(pending)).toBe(false);
    expect(await r2ObjectExists(`photos/${OWNER.id}/fake.jpg`)).toBe(false);
    expect((await ownerPhotos()).some((p) => p.title === "Fake")).toBe(false);

    // A real JPEG with a fake small preview: the photo is kept, the preview isn't.
    const real = `uploads/${OWNER.id}/real.jpg`;
    await putR2Object(real, jpegBytes(30));
    await putR2Object(`${real}.thumb.jpg`, "not a jpeg at all");
    const ok = await page.request.post("/api/upload/commit", { data: { r2Key: real, title: "Real" } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).photo.thumb_key).toBeNull();
    expect(await r2ObjectExists(`photos/${OWNER.id}/real.jpg.thumb.jpg`)).toBe(false);

    // Upload through the server: the same check.
    const viaServer = await page.request.post("/api/upload/file", {
      multipart: { file: { name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("GIF89a-but-not-really-a-jpeg") }, title: "Fake 2" },
    });
    expect(viaServer.status()).toBe(400);
    expect((await ownerPhotos()).some((p) => p.title === "Fake 2")).toBe(false);
  });

  test("changes sent from another website are refused", async ({ page, baseURL }) => {
    const evil = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
    expect((await page.request.post("/api/collections", { data: { title: "From Evil" }, headers: evil })).status()).toBe(403);
    expect((await page.request.delete("/api/photos/p01", { headers: evil })).status()).toBe(403);
    expect((await page.request.patch("/api/settings", { data: { theme: "dark" }, headers: evil })).status()).toBe(403);
    // Older browsers only say where the page was.
    expect((await page.request.post("/api/collections", { data: { title: "From Evil" }, headers: { origin: "https://evil.example" } })).status()).toBe(403);
    // The photo domain is a different site too.
    expect((await page.request.post("/api/collections", { data: { title: "From Photos" }, headers: { origin: "http://photos.example", "sec-fetch-site": "same-site" } })).status()).toBe(403);
    expect((await mockState()).collections.some((c) => c.slug === "from-evil" || c.slug === "from-photos")).toBe(false);
    expect((await ownerPhotos()).some((p) => p.id === "p01")).toBe(true);
    // The site's own pages still work.
    await setPlan(OWNER.id, "pro");
    const own = await page.request.post("/api/collections", { data: { title: "From Home" }, headers: { origin: new URL(baseURL!).origin, "sec-fetch-site": "same-origin" } });
    expect(own.status()).toBe(200);
  });

  test("renaming or deleting a collection straight through Supabase keeps its photos with it", async () => {
    // (supabase/migrations/20261212…) Otherwise the photos would keep the old
    // name, which shows as an extra collection past the plan's limit.
    const headers = { apikey: "test-anon-key", Authorization: `Bearer ${testAccessToken(OWNER)}`, "Content-Type": "application/json" };
    const renamed = await fetch(`${MOCK_SUPABASE}/rest/v1/collections?user_id=eq.${OWNER.id}&slug=eq.lisbon`, { method: "PATCH", headers, body: JSON.stringify({ slug: "sneaky" }) });
    expect(renamed.status).toBe(204);
    let photos = await ownerPhotos();
    expect(photos.filter((p) => p.collection_slug === "lisbon")).toHaveLength(0);
    expect(photos.filter((p) => p.collection_slug === "sneaky").length).toBeGreaterThan(0);

    const deleted = await fetch(`${MOCK_SUPABASE}/rest/v1/collections?user_id=eq.${OWNER.id}&slug=eq.sneaky`, { method: "DELETE", headers });
    expect(deleted.status).toBe(204);
    photos = await ownerPhotos();
    expect(photos.filter((p) => p.collection_slug === "sneaky")).toHaveLength(0);
  });

  test("editing a photo that isn't yours (or doesn't exist) creates nothing", async ({ page }) => {
    await setPlan(OWNER.id, "pro");
    const res = await page.request.patch("/api/photos/00000000-0000-4000-8000-000000000000", { data: { title: "Ghost", collectionSlug: "Ghost Town" } });
    expect(res.status()).toBe(404);
    expect((await mockState()).collections.some((c) => c.slug === "ghost-town")).toBe(false);
  });

  test("a rejected upload is removed from uploads/", async ({ page }) => {
    const pending = `uploads/${OWNER.id}/bad.jpg`;
    await putR2Object(pending, "1234567", "image/svg+xml");
    const res = await page.request.post("/api/upload/commit", { data: { r2Key: pending, title: "Bad" } });
    expect(res.status()).toBe(400);
    expect(await r2ObjectExists(pending)).toBe(false);
  });

  test("users can't add or remove photo rows themselves: only the server does, with the files", async ({ page }) => {
    // Straight to the database with the user's own sign-in, skipping the site.
    const asOwner = { Authorization: `Bearer ${testAccessToken(OWNER)}`, apikey: "test-anon-key", "Content-Type": "application/json" };
    const del = await fetch(`${MOCK_SUPABASE}/rest/v1/photos?id=eq.p01`, { method: "DELETE", headers: asOwner });
    expect(del.status).toBe(403);
    const add = await fetch(`${MOCK_SUPABASE}/rest/v1/photos`, {
      method: "POST",
      headers: asOwner,
      body: JSON.stringify({ user_id: OWNER.id, title: "x", file_name: "x.jpg", file_size: 1, r2_key: `photos/${OWNER.id}/x.jpg`, public_url: "x" }),
    });
    expect(add.status).toBe(403);
    expect((await mockState()).photos.find((p) => p.id === "p01")).toBeTruthy();

    // Through the site, the row and its file go together.
    const key = `photos/${OWNER.id}/p01_arch-landscape.jpg`;
    await putR2Object(key, "original");
    expect((await page.request.delete("/api/photos/p01")).status()).toBe(200);
    expect((await mockState()).photos.find((p) => p.id === "p01")).toBeUndefined();
    expect(await r2ObjectExists(key)).toBe(false);
  });

  test("deleting a collection with its photos removes every file, even past 1000 photos", async ({ page }) => {
    await setPlan(OWNER.id, "ultra");
    const many = Array.from({ length: 1005 }, (_, i) => ({
      id: `bulk-${i}`, user_id: OWNER.id, title: `Bulk ${i}`, file_name: "b.jpg", file_size: 10,
      r2_key: `photos/${OWNER.id}/bulk-${i}.jpg`, public_url: "http://127.0.0.1:54329/images/arch-landscape.jpg",
      collection_slug: "bulk", created_at: "2026-01-01T00:00:00Z",
    }));
    await seedRows("photos", many);
    for (const i of [0, 999, 1000, 1004]) await putR2Object(`photos/${OWNER.id}/bulk-${i}.jpg`, "x");
    const res = await page.request.delete("/api/collections/bulk", { data: { photos: "delete" } });
    expect(res.status()).toBe(200);
    expect((await res.json()).deletedPhotos).toBe(1005);
    for (const i of [0, 999, 1000, 1004]) expect(await r2ObjectExists(`photos/${OWNER.id}/bulk-${i}.jpg`)).toBe(false);
    expect((await mockState()).photos.filter((p) => String(p.id).startsWith("bulk-"))).toHaveLength(0);
  });

  test("commit without an uploaded file is refused", async ({ page }) => {
    const res = await page.request.post("/api/upload/commit", { data: { r2Key: `uploads/${OWNER.id}/missing.jpg` } });
    expect(res.status()).toBe(400);
  });

  test("presign rejects unsafe or oversized files", async ({ page }) => {
    const presign = (data: object) => page.request.post("/api/upload/presign", { data });
    expect((await presign({ fileName: "x.svg", fileSize: 100, contentType: "image/svg+xml" })).status()).toBe(400);
    expect((await presign({ fileName: "x.heic", fileSize: 100, contentType: "image/heic" })).status()).toBe(400);
    expect((await presign({ fileName: "x.jpg", fileSize: 0 })).status()).toBe(400);
    expect((await presign({ fileName: "x.jpg", fileSize: 60 * 1024 * 1024 })).status()).toBe(400);
    const ok = await presign({ fileName: "x.jpg", fileSize: 100, contentType: "image/jpeg" });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).r2Key).toMatch(new RegExp(`^uploads/${OWNER.id}/`));
  });

  test("checkout explains payments aren't set up without a Stripe key", async ({ page }) => {
    expect((await page.request.post("/api/stripe/checkout", { data: { planTarget: "pro" } })).status()).toBe(503);
    expect((await ownerRow()).plan).toBe("free");
  });
});

test.describe("Stripe webhook", () => {
  const SECRET = "whsec_test_oddframed"; // matches TEST_SERVER_ENV
  const stripe = new Stripe("sk_test_unused");
  const send = (request: APIRequestContext, event: object, secret = SECRET) => {
    const payload = JSON.stringify(event);
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return request.post("/api/stripe/webhook", {
      data: payload,
      headers: { "content-type": "application/json", "stripe-signature": signature },
    });
  };
  const checkoutCompleted = (plan: string) => ({
    id: "evt_1",
    type: "checkout.session.completed",
    data: {
      object: {
        object: "checkout.session",
        mode: "subscription",
        payment_status: "paid",
        customer: "cus_owner",
        subscription: "sub_new",
        client_reference_id: OWNER.id,
        metadata: { userId: OWNER.id, planTarget: plan },
      },
    },
  });
  const subscriptionEvent = (type: string, id: string, status: string) => ({
    id: `evt_${type}`,
    type,
    data: { object: { object: "subscription", id, status, customer: "cus_owner", items: { data: [] } } },
  });

  test("forged or unsigned events change nothing", async ({ request }) => {
    const fake = checkoutCompleted("ultra");
    expect((await request.post("/api/stripe/webhook", { data: fake })).status()).toBe(400);
    expect((await send(request, fake, "whsec_attacker_guess")).status()).toBe(400);
    expect((await ownerRow()).plan).toBe("free");
  });

  test("a paid checkout upgrades the plan, and only the current subscription can downgrade it", async ({ request }) => {
    expect((await send(request, checkoutCompleted("ultra"))).status()).toBe(200);
    expect(await ownerRow()).toMatchObject({ plan: "ultra", stripe_customer_id: "cus_owner", stripe_subscription_id: "sub_new" });

    // An old subscription ending must not undo the new one.
    expect((await send(request, subscriptionEvent("customer.subscription.deleted", "sub_old", "canceled"))).status()).toBe(200);
    expect((await ownerRow()).plan).toBe("ultra");

    expect((await send(request, subscriptionEvent("customer.subscription.deleted", "sub_new", "canceled"))).status()).toBe(200);
    expect(await ownerRow()).toMatchObject({ plan: "free", stripe_subscription_id: null });
  });
});

test.describe("free accounts per network", () => {
  const verifierCookie = (baseURL: string) => ({
    name: "sb-127-auth-token-code-verifier",
    value: "base64-" + Buffer.from(JSON.stringify("test-verifier")).toString("base64url"),
    url: baseURL,
  });

  async function signUp(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, baseURL: string, n: number, ip: string) {
    const ctx = await playwright.request.newContext({
      baseURL,
      // The address as the host in front reports it: X-Real-IP on Node,
      // CF-Connecting-IP on Cloudflare (which sets it itself in production).
      extraHTTPHeaders: { "x-real-ip": ip, "cf-connecting-ip": ip },
      storageState: { cookies: [{ ...verifierCookie(baseURL), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const }], origins: [] },
    });
    const res = await ctx.get(`/auth/callback?code=newuser-${n}`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toBe("/");
    return ctx;
  }

  test("the third new free account from one network can't upload; other networks can", async ({ playwright, baseURL }) => {
    const ip = "203.0.113.7";
    const presign = (ctx: APIRequestContext) =>
      ctx.post("/api/upload/presign", { data: { fileName: "a.jpg", fileSize: 1000, contentType: "image/jpeg" } });

    const first = await signUp(playwright, baseURL!, 1, ip);
    const second = await signUp(playwright, baseURL!, 2, ip);
    const third = await signUp(playwright, baseURL!, 3, ip);
    const elsewhere = await signUp(playwright, baseURL!, 4, "198.51.100.9");

    expect((await presign(first)).status()).toBe(200);
    expect((await presign(second)).status()).toBe(200);
    const blocked = await presign(third);
    expect(blocked.status()).toBe(403);
    expect((await blocked.json()).details).toMatch(/Upgrade/);
    expect((await presign(elsewhere)).status()).toBe(200);

    // Only a keyed hash of the address is stored, never the address itself.
    const state = await mockState();
    const hashes = (state as unknown as { signup_ips: { ip_hash: string }[] }).signup_ips.map((r) => r.ip_hash);
    expect(hashes).toHaveLength(4);
    expect(hashes.join()).not.toContain(ip);

    // Signing in again later doesn't count as another account.
    await signUp(playwright, baseURL!, 1, ip);
    expect((await mockState() as unknown as { signup_ips: unknown[] }).signup_ips).toHaveLength(4);
  });
});

test.describe("photos, collections and your account", () => {
  test.beforeEach(async ({ context, baseURL, page }) => {
    await loginAs(context, baseURL!);
    // Place names come from Mapbox: answer for it, so tests never use the network.
    await page.route(/api\.mapbox\.com\/search\/geocode/, (route) =>
      route.fulfill({
        json: { features: [{ properties: { name: "Paris", feature_type: "place", context: { country: { name: "France" } } } }] },
      }),
    );
  });

  test("an upload saves a small preview and the place name", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await expect(page.locator('img[alt="Exif paris"]')).toBeVisible();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const photo = (await ownerPhotos()).find((p) => p.title === "Exif paris")! as Record<string, unknown>;
    expect(photo.collection_slug).toBe("unsorted");
    expect(photo.thumb_key).toBe(`${photo.r2_key}.thumb.jpg`);
    expect(await r2ObjectExists(String(photo.thumb_key))).toBe(true);
    expect(photo.place).toBe("Paris, France");
    expect(photo.focal_length ?? null).toBeNull(); // this file has none: nothing is made up

    // The gallery shows the small preview, not the full photo.
    await page.goto("/collections/unsorted");
    await expect(page.locator(`[id="${photo.id}"] img`)).toHaveAttribute("src", new RegExp(`${String(photo.thumb_key).replace(/[.]/g, "\\.")}$`));
  });

  test("the viewer: details, location, download, and the Back button", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await page.locator('[id="p01"]').click();
    const viewer = page.getByRole("dialog");
    await expect(viewer.getByRole("heading", { name: "Alfama Rooftops" })).toBeVisible();
    await expect(page).toHaveURL(/\?photo=p01$/);
    await expect(viewer.getByText("3 / 3")).toBeVisible(); // newest first: the oldest photo is last
    await expect(viewer.getByText("600 × 400")).toBeVisible();
    await expect(viewer.getByRole("link", { name: "Show on map" })).toHaveCount(0);
    await expect(viewer.getByRole("button", { name: "Full size" })).toHaveCount(0);

    // Hovering the coordinates shows a small map, like the one for choosing a
    // location, with only this photo on it and a switch to satellite photos.
    const coordinates = viewer.getByRole("button", { name: "38.7223, -9.1393, show on a map" });
    await coordinates.hover();
    const preview = viewer.getByRole("group", { name: "Map of where Alfama Rooftops was taken" });
    await expect(preview).toBeVisible();
    await expect(preview.locator(".mapboxgl-marker img")).toHaveCount(1); // this one photo
    await preview.getByRole("button", { name: "satellite" }).click();
    await expect(preview.getByRole("button", { name: "satellite" })).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(5, 5);
    await expect(preview).toBeHidden();
    await expect(viewer.getByRole("link", { name: /Download/ })).toHaveAttribute("href", "/api/photos/p01/download");

    // Previous photo, then Back closes the viewer instead of leaving the page.
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("2 / 3")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/collections\/lisbon$/);

    // A link straight to a photo opens it.
    await page.goto("/collections/lisbon?photo=p02");
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Ribeira" })).toBeVisible();
  });

  test("a photo's location shows its place name, in the text colour; coordinates only without one; phone lenses get plain names", async ({ page }) => {
    await seedRows("photos", [{
      id: "p30", user_id: OWNER.id, title: "Tram 28", description: "", file_name: "land-landscape.jpg", r2_key: `photos/${OWNER.id}/p30_land-landscape.jpg`,
      public_url: `${MOCK_SUPABASE}/images/land-landscape.jpg`, file_size: 42000, width: 600, height: 400, latitude: 38.7116, longitude: -9.1295,
      place: "Alfama · Lisbon · Portugal", collection_slug: "lisbon", taken_at: "2026-01-12T10:00:00Z", created_at: "2026-02-02T10:00:00Z",
      camera: "iPhone 17 Pro", lens: "iPhone 17 Pro back triple camera 16.891mm f/2.8",
    }]);
    await page.goto("/collections/lisbon?photo=p30");
    const viewer = page.getByRole("dialog");
    const place = viewer.getByRole("button", { name: "Alfama · Lisbon · Portugal, show on a map" });
    await expect(place).toBeVisible();
    await expect(viewer.getByText("38.7116, -9.1295")).toHaveCount(0);
    // A phone's lens is named the way the phone names it.
    await expect(viewer.getByText("iPhone 17 Pro Telephoto camera")).toBeVisible();
    const look = await place.evaluate((el) => {
      const style = getComputedStyle(el);
      const text = getComputedStyle(el.closest("dd")!).color;
      return { color: style.color, text, line: style.textDecorationColor };
    });
    expect(look.color).toBe(look.text); // not blue
    await place.hover();
    await expect(viewer.getByRole("group", { name: "Map of where Tram 28 was taken" })).toBeVisible();

    // The editor still shows the coordinates.
    await viewer.getByRole("button", { name: /Edit Parameters/ }).click();
    await expect(viewer.getByLabel("Latitude")).toHaveValue("38.7116");
  });

  test("download gives the original file under its own name, for the owner only", async ({ page, playwright, baseURL }) => {
    const res = await page.request.get("/api/photos/p01/download", { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    const location = new URL(res.headers()["location"], "http://site.test");
    expect(location.origin).toBe(MOCK_R2);
    expect(decodeURIComponent(location.pathname)).toContain(`photos/${OWNER.id}/`);
    expect(location.searchParams.get("response-content-disposition")).toMatch(/^attachment/);

    const anonymous = await playwright.request.newContext({ baseURL });
    expect((await anonymous.get("/api/photos/p01/download", { maxRedirects: 0 })).status()).toBe(401);
  });

  test("a collection downloads as a .zip of its original files, for the owner only", async ({ page, playwright, baseURL }) => {
    await putR2Object(`photos/${OWNER.id}/p01_arch-landscape.jpg`, "ALFAMA-ORIGINAL-BYTES");
    await putR2Object(`photos/${OWNER.id}/p02_land-portrait.jpg`, "RIBEIRA-ORIGINAL-BYTES");
    // (Tram 28's file is missing: it is left out, the rest still downloads.)

    await page.goto("/collections");
    await settle(page);
    const button = page.getByRole("link", { name: "Download Lisbon as a .zip" });
    await expect(button).toHaveAttribute("href", "/api/collections/lisbon/download");
    // Between renaming and deleting.
    const order = await page.locator('a[href="/collections/lisbon"]').first().locator("..").evaluate((el) =>
      [...el.querySelectorAll("button, a[download]")].map((b) => b.getAttribute("aria-label")),
    );
    expect(order).toEqual(["Rename Lisbon", "Download Lisbon as a .zip", "Delete Lisbon"]);

    const download = page.waitForEvent("download");
    await button.click({ force: true }); // shown on hover
    expect((await download).suggestedFilename()).toBe("Lisbon.zip");

    const res = await page.request.get("/api/collections/lisbon/download");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/zip");
    const zip = await res.body();
    expect(zip.subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
    const text = zip.toString("latin1");
    expect(text).toContain("Alfama Rooftops.jpg");
    expect(text).toContain("ALFAMA-ORIGINAL-BYTES");
    expect(text).toContain("RIBEIRA-ORIGINAL-BYTES");
    expect(text).not.toContain("Tram 28");
    expect(zip.subarray(-22, -18).toString("latin1")).toBe("PK\x05\x06"); // a complete zip

    const anonymous = await playwright.request.newContext({ baseURL });
    expect((await anonymous.get("/api/collections/lisbon/download")).status()).toBe(401);
  });

  test("search and camera filter inside a collection", async ({ page }) => {
    await page.goto("/collections/lisbon");
    const ids = () => page.locator("[data-image-card]").evaluateAll((els) => els.map((e) => e.id));
    await page.getByRole("searchbox", { name: "Search this collection" }).fill("ribei");
    await expect.poll(ids).toEqual(["p02"]);
    await page.getByRole("searchbox", { name: "Search this collection" }).fill("nothing like this");
    await expect(page.getByText(/No photos match/)).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect.poll(async () => (await ids()).length).toBe(3);

    await page.goto("/collections/iceland");
    await page.getByLabel("Lens").selectOption("RF-S 18-45mm");
    await expect.poll(ids).toEqual(["p04"]);
  });

  test("delete a collection: keep its photos in Unsorted, or delete them too", async ({ page }) => {
    await page.goto("/collections");
    await settle(page);
    await page.getByRole("button", { name: "Delete Lisbon" }).click({ force: true }); // shown on hover
    await page.getByRole("alertdialog", { name: "Delete Lisbon?" }).getByRole("button", { name: "Keep photos" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Lisbon" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Unsorted" })).toBeVisible();
    let state = await mockState();
    expect(state.collections.find((c) => c.slug === "lisbon")).toBeUndefined();
    expect(state.photos.filter((p) => ["p01", "p02", "p03"].includes(String(p.id))).map((p) => p.collection_slug)).toEqual(["unsorted", "unsorted", "unsorted"]);

    await page.getByRole("button", { name: "Delete Iceland" }).click({ force: true });
    await page.getByRole("alertdialog", { name: "Delete Iceland?" }).getByRole("button", { name: "Delete photos too" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Iceland" })).toHaveCount(0);
    state = await mockState();
    expect(state.photos.filter((p) => ["p04", "p05", "p06"].includes(String(p.id)))).toHaveLength(0);
    expect(state.collections.find((c) => c.slug === "iceland")).toBeUndefined();
  });

  test("the viewer's X closes the photo (also while editing) and stays on the page", async ({ page }) => {
    await page.goto("/collections");
    await page.locator('a[href="/collections/lisbon"]').first().click();
    await expect(page).toHaveURL(/\/collections\/lisbon$/);
    for (const editing of [false, true]) {
      await page.locator('[id="p01"]').click();
      if (editing) await page.getByRole("button", { name: /Edit Parameters/ }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/collections\/lisbon$/);
    }
  });

  test("the map fits all photos, and a pin opens its photo", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Show all my photos" })).toHaveCount(0); // no extra map button
    await expect(page.getByRole("button", { name: "Reset the map" })).toBeVisible(); // on every screen
    // Only photos that would cover each other start as a bubble: Iceland's
    // three, and Tokyo with Kyoto. Sapporo, further north, shows on its own.
    const iceland = page.getByRole("button", { name: "3 photos here" });
    await expect(iceland).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Open Sapporo Snow" })).toBeVisible();
    await iceland.click();
    // It zooms to just around that group: its photos spread over most of the map.
    const map = (await page.locator(".mapboxgl-map").boundingBox())!;
    const spread = async () => {
      const boxes = await Promise.all(["Harpa", "Reynisfjara", "Akureyri"].map((t) => page.getByRole("button", { name: `Open ${t}` }).boundingBox()));
      if (boxes.some((box) => !box)) return 0;
      const xs = boxes.map((box) => box!.x), ys = boxes.map((box) => box!.y);
      return Math.max((Math.max(...xs) - Math.min(...xs)) / map.width, (Math.max(...ys) - Math.min(...ys)) / map.height);
    };
    await expect.poll(spread, { timeout: 10_000 }).toBeGreaterThan(0.35);
    await page.getByRole("button", { name: "Open Harpa" }).click();
    await expect(page).toHaveURL(/\/collections\/iceland\?photo=p04$/);
  });

  test("pointing at a photo on the map shows its card; Settings choose what the card shows", async ({ page }) => {
    const pointAtTableMountain = async () => {
      await page.goto("/");
      const pin = page.getByRole("button", { name: "Open Table Mountain" });
      await expect(pin).toBeVisible();
      await page.waitForTimeout(1500); // the map settles
      await pin.hover();
      return pin;
    };
    let pin = await pointAtTableMountain();
    await expect(pin).toContainText("Canon EOS R50");
    await expect(pin).toContainText("ƒ/8");
    // When it was taken always shows (in the viewer's language).
    await expect(pin).toContainText("2026");

    await page.goto("/settings#map");
    const map = page.locator("#map");
    await expect(map.getByRole("button", { name: "Date taken" })).toHaveCount(0); // always on, so no switch
    await map.getByRole("button", { name: "Camera & lens" }).click();
    await expect(map.getByRole("button", { name: "Camera & lens" })).toHaveAttribute("aria-pressed", "false");
    await expect(map.getByRole("figure")).toContainText("2024"); // the preview card shows the date too
    await saved(page);
    expect((await ownerSettings()).map_card).toEqual(["title", "exposure"]);

    pin = await pointAtTableMountain();
    await expect(pin).toContainText("2026");
    await expect(pin).not.toContainText("Canon EOS R50");
  });

  test("a collection page shows only its photos, with no map", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await expect(page.locator("[data-image-card]")).toHaveCount(3);
    await expect(page.locator(".mapboxgl-map")).toHaveCount(0);
  });

  test("a menu on the map chooses which collections it shows, and remembers it", async ({ page }) => {
    await page.goto("/");
    const menu = page.getByRole("button", { name: /^Collections on the map/ });
    await expect(menu).toHaveAccessibleName("Collections on the map: All collections");
    await expect(page.getByRole("button", { name: "3 photos here" })).toHaveCount(1); // Iceland
    await page.waitForTimeout(1500); // the map settles

    await menu.click();
    const list = page.getByRole("group", { name: "Collections on the map" });
    await expect(list.getByRole("checkbox")).toHaveCount(5); // All, then Iceland, Lisbon, Tokyo, Travels
    await list.getByRole("checkbox", { name: /Iceland/ }).uncheck();
    await expect(page.getByRole("button", { name: "3 photos here" })).toHaveCount(0);
    await expect(menu).toHaveAccessibleName("Collections on the map: 3 collections");
    await list.getByRole("checkbox", { name: /Lisbon/ }).uncheck();
    await list.getByRole("checkbox", { name: /Travels/ }).uncheck();
    await expect(menu).toHaveAccessibleName("Collections on the map: Tokyo");
    // Only Tokyo's photos; the map flies to them.
    await expect.poll(() => page.locator(".mapboxgl-marker").getByRole("button", { name: /^Open (?!Sapporo Snow|Shibuya Crossing|Fushimi Inari)/ }).count()).toBe(0);
    await expect(page.getByRole("button", { name: "Open Sapporo Snow" })).toBeVisible();

    // Remembered on this device.
    await page.reload();
    await expect(menu).toHaveAccessibleName("Collections on the map: Tokyo");
    await menu.click();
    await list.getByRole("checkbox", { name: "All collections" }).check();
    await expect(menu).toHaveAccessibleName("Collections on the map: All collections");
    await expect(page.getByRole("button", { name: "3 photos here" })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
  });

  test("a second menu on the map chooses which years it shows, and remembers it", async ({ page }) => {
    const taken = (id: string, title: string, at: string, lat: number, lng: number) => ({
      id, user_id: OWNER.id, title, description: "", file_name: "land-portrait.jpg", r2_key: `photos/${OWNER.id}/${id}_land-portrait.jpg`,
      public_url: `${MOCK_SUPABASE}/images/land-portrait.jpg`, file_size: 46000, width: 400, height: 600, latitude: lat, longitude: lng,
      collection_slug: "travels", camera: null, lens: null, aperture: null, shutter_speed: null, iso: null, taken_at: at, created_at: "2026-05-07T10:00:00Z",
    });
    await seedRows("photos", [
      taken("y1", "Vilnius old town", "2019-06-01T12:00:00Z", 54.6872, 25.2797),
      taken("y2", "Cairo market", "2023-03-10T12:00:00Z", 30.0444, 31.2357),
    ]);
    await page.goto("/");
    const menu = page.getByRole("button", { name: /^Years on the map/ });
    await expect(menu).toHaveAccessibleName("Years on the map: All years");
    await expect(page.getByRole("button", { name: "Open Sapporo Snow" })).toBeVisible();
    await page.waitForTimeout(1500); // the map settles

    await menu.click();
    const list = page.getByRole("group", { name: "Years on the map" });
    // All, then newest first.
    await expect(list.getByRole("checkbox")).toHaveCount(4);
    await expect(list.locator("label")).toHaveText([/All years/, /^2026/, /^2023/, /^2019/]);
    await list.getByRole("checkbox", { name: /^2026/ }).uncheck();
    await expect(menu).toHaveAccessibleName("Years on the map: 2 years");
    await expect(page.getByRole("button", { name: "Open Sapporo Snow" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open Vilnius old town" })).toBeVisible();
    await list.getByRole("checkbox", { name: /^2023/ }).uncheck();
    await expect(menu).toHaveAccessibleName("Years on the map: 2019");
    await expect(page.getByRole("button", { name: "Open Cairo market" })).toHaveCount(0);

    // Remembered on this device; the collections menu still works alongside it.
    await page.reload();
    await expect(menu).toHaveAccessibleName("Years on the map: 2019");
    await expect(page.getByRole("button", { name: /^Collections on the map/ })).toBeVisible();
    await menu.click();
    await list.getByRole("checkbox", { name: "All years" }).check();
    await expect(menu).toHaveAccessibleName("Years on the map: All years");
    await expect(page.getByRole("button", { name: "Open Sapporo Snow" })).toBeVisible();
  });

  test("with photos from one year only, there's no year menu", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /^Collections on the map/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Years on the map/ })).toHaveCount(0);
  });

  test("photos taken at one spot open one at a time from their number, with arrows between them", async ({ page }) => {
    // Three more photos at Table Mountain (one about 20 m away).
    const spot = (id: string, title: string, taken: string, lat = -33.9628, lng = 18.4098) => ({
      id, user_id: OWNER.id, title, description: "", file_name: "land-portrait.jpg", r2_key: `photos/${OWNER.id}/${id}_land-portrait.jpg`,
      public_url: `${MOCK_SUPABASE}/images/land-portrait.jpg`, file_size: 46000, width: 400, height: 600, latitude: lat, longitude: lng,
      collection_slug: "travels", camera: null, lens: null, aperture: null, shutter_speed: null, iso: null, taken_at: taken, created_at: "2026-05-07T10:00:00Z",
    });
    await seedRows("photos", [
      spot("p20", "Cable car", "2026-05-05T09:00:00Z"),
      spot("p21", "Summit at dusk", "2026-05-05T19:00:00Z"),
      spot("p22", "Lion's Head view", "2026-05-05T12:00:00Z", -33.9629, 18.4100),
    ]);
    await page.goto("/");
    const group = page.getByRole("button", { name: "4 photos here" });
    await expect(group).toBeVisible();
    await page.waitForTimeout(1500); // the map settles
    await group.click();

    const carousel = page.getByRole("group", { name: "4 photos taken here" });
    await expect(carousel).toBeVisible();
    // In the order they were taken: Cable car (9:00), Lion's Head (12:00), Table Mountain (15:00), Summit (19:00).
    await expect(carousel.getByRole("button", { name: "Open Cable car" })).toBeVisible();
    await expect(carousel).toContainText("1 / 4");
    await carousel.getByRole("button", { name: "Next photo" }).click();
    await expect(carousel.getByRole("button", { name: "Open Lion's Head view" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(carousel).toContainText("3 / 4");
    await carousel.getByRole("button", { name: "Previous photo" }).click();
    await carousel.getByRole("button", { name: "Previous photo" }).click();
    await carousel.getByRole("button", { name: "Previous photo" }).click(); // round to the last
    await expect(carousel.getByRole("button", { name: "Open Summit at dusk" })).toBeVisible();
    await expect(carousel).toContainText("4 / 4");
    await page.keyboard.press("Escape");
    await expect(carousel).toHaveCount(0);

    // The group's number opens it again; a photo on it opens in its collection.
    await group.click();
    await carousel.getByRole("button", { name: "Open Cable car" }).click();
    await expect(page).toHaveURL(/\/collections\/travels\?photo=p20$/);
    await expect(page.getByRole("heading", { name: "Cable car" })).toBeVisible();
  });

  test("on touch screens the first tap on a map photo shows its card, the next one opens it", async ({ browser, baseURL }) => {
    const context = await newContext(browser, PHONE);
    await loginAs(context, baseURL!);
    const page = await context.newPage();
    await page.goto("/");
    const bubble = page.getByRole("button", { name: "3 photos here" }).first();
    await expect(bubble).toBeVisible();
    await page.waitForTimeout(2000);
    const anyPin = page.locator(".mapboxgl-marker").getByRole("button", { name: /^Open / }).first();
    await expect(anyPin).toBeVisible();
    const name = (await anyPin.getAttribute("aria-label"))!.replace(/^Open /, "");
    await anyPin.tap();
    await expect(anyPin).toContainText(name); // the card, inside the photo's button
    await expect(page).toHaveURL(/\/$/); // not opened yet
    await anyPin.locator("span").last().tap(); // tapping the card opens the photo
    await expect(page).toHaveURL(/\/collections\/[a-z-]+\?photo=p\d+$/);
    await context.close();
  });

  test("on a phone, a button beside the satellite one takes the map back to the start", async ({ browser, baseURL }) => {
    const context = await newContext(browser, PHONE);
    await loginAs(context, baseURL!);
    const page = await context.newPage();
    await page.goto("/");
    const reset = page.getByRole("button", { name: "Reset the map" });
    await expect(reset).toBeVisible();
    // The same round button, just left of the satellite one.
    const [r, s] = [(await reset.boundingBox())!, (await page.getByRole("button", { name: "Satellite view" }).boundingBox())!];
    expect([r.width, r.height, r.y]).toEqual([s.width, s.height, s.y]);
    expect(r.x + r.width).toBeLessThan(s.x);
    expect(s.x - (r.x + r.width)).toBeLessThan(16);

    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await page.waitForTimeout(2000);
    // Groups on the near side of the globe (Mapbox fades out the far side's).
    const groups = page.locator('.mapboxgl-marker[style*="opacity: 1"]').getByRole("button", { name: /photos here/ });
    const before = await groups.count();
    expect(before).toBeGreaterThan(0);
    await groups.first().tap({ timeout: 5000 }); // zooms in to that group
    await expect.poll(() => groups.count(), { timeout: 10_000 }).toBeLessThan(before);
    await reset.tap();
    await expect.poll(() => groups.count(), { timeout: 10_000 }).toBe(before);
    await context.close();
  });

  test("photos group only where they would overlap", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await page.waitForTimeout(2000);
    const pins = await page
      .locator(".mapboxgl-marker")
      .evaluateAll((markers) =>
        markers
          .filter((marker) => marker.querySelector('[aria-label^="Open "]'))
          .map((marker) => {
            const box = marker.querySelector('[aria-label^="Open "] > span')!.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2, size: box.width };
          }),
      );
    expect(pins.length).toBeGreaterThan(1);
    // Photos shown on their own don't cover each other (and see the test above: far-apart ones aren't grouped).
    for (const [i, a] of pins.entries()) {
      for (const b of pins.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.size * 0.8);
    }
  });

  test("Settings -> Map sets how big photos appear on the map", async ({ page }) => {
    const pinWidth = async () => {
      await page.goto("/");
      const pin = page.getByRole("button", { name: "Open Table Mountain" });
      await expect(pin).toBeVisible();
      await page.waitForTimeout(1500); // the map settles
      return (await pin.boundingBox())!.width;
    };
    const medium = await pinWidth();
    await page.goto("/settings#map");
    const large = page.locator("#map").getByRole("radio", { name: "Large" });
    await expect(page.locator("#map").getByRole("radio", { name: "Medium" })).toHaveAttribute("aria-checked", "true");
    await large.click();
    await expect(large).toHaveAttribute("aria-checked", "true");
    await saved(page);
    expect((await ownerSettings()).map_pin_size).toBe("large");
    expect(await pinWidth()).toBeGreaterThan(medium * 1.25);
  });

  test("the map switches to satellite photos and remembers it", async ({ page }) => {
    await page.goto("/");
    const satellite = page.getByRole("button", { name: "Satellite view" });
    await expect(satellite).toHaveAttribute("aria-pressed", "false");
    const tiles = page.waitForRequest(/api\.mapbox\.com\/v4\/mapbox\.satellite\//);
    await satellite.click();
    await tiles; // the map's own satellite tiles (included in its map load)
    await expect(satellite).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: "Satellite view" })).toHaveAttribute("aria-pressed", "true");
  });

  test("download my data, then delete the account for good", async ({ page }) => {
    await putR2Object(`photos/${OWNER.id}/stored.jpg`, "x");
    await putR2Object(`avatars/${OWNER.id}/me.jpg`, "x");
    await putR2Object(`photos/${OTHER_USER.id}/theirs.jpg`, "x");

    await page.goto("/settings");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download my data/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^oddframed-data-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(readFileSync(await download.path(), "utf8"));
    expect(data.photos).toHaveLength(11);
    expect(data.collections.map((c: { slug: string }) => c.slug)).toContain("lisbon");

    await page.getByRole("button", { name: "Delete account" }).click();
    const confirm = page.getByRole("alertdialog", { name: /Delete your account/ });
    await expect(confirm.getByRole("button", { name: "Delete everything" })).toBeDisabled();
    await confirm.getByLabel("Type DELETE to confirm").fill("delete");
    await confirm.getByRole("button", { name: "Delete everything" }).click();

    await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible({ timeout: 15_000 });
    const state = await mockState();
    expect(state.users.find((u) => u.id === OWNER.id)).toBeUndefined();
    expect(state.photos.filter((p) => p.user_id === OWNER.id)).toHaveLength(0);
    expect(state.objects.filter((k) => k.includes(OWNER.id))).toHaveLength(0);
    expect(state.objects).toContain(`photo-storage/photos/${OTHER_USER.id}/theirs.jpg`); // nobody else's files
  });
});

test.describe("sessions", () => {
  // Sign-ins last an hour; proxy.ts renews them on the way in and hands the
  // browser the new one (pages can't set cookies themselves).
  test("an expired sign-in is renewed on the next page, and the browser gets the new one", async ({ context, baseURL }) => {
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const past = Math.floor(Date.now() / 1000) - 60;
    const expired = {
      access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: OWNER.id, role: "authenticated", aud: "authenticated", exp: past, email: OWNER.email })}.test`,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: past,
      refresh_token: `refresh-${OWNER.id}`,
      user: { id: OWNER.id, aud: "authenticated", role: "authenticated", email: OWNER.email, app_metadata: { provider: "google" }, user_metadata: { full_name: OWNER.full_name } },
    };
    const name = "sb-127-auth-token";
    await context.addCookies([{ name, value: "base64-" + b64(expired), url: baseURL! }]);

    // No browser scripts run here: only the server can have renewed it.
    const response = await context.request.get("/collections", { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(OWNER.full_name);
    const { refreshes } = (await mockState()) as unknown as { refreshes: string[] };
    expect(refreshes).toContain(`refresh-${OWNER.id}`);

    const setCookie = response.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value);
    const renewed = setCookie.find((value) => value.startsWith(`${name}=`));
    expect(renewed, "the renewed session is sent to the browser").toBeTruthy();
    const value = decodeURIComponent(renewed!.slice(name.length + 1).split(";")[0]);
    const session = JSON.parse(Buffer.from(value.replace(/^base64-/, ""), "base64url").toString());
    expect(session.expires_at).toBeGreaterThan(Date.now() / 1000);
  });
});

// Every new Mapbox map is a billable map load (one request to /map-sessions/v1
// as it starts). Within one visit the site creates a map once and reuses it.
test.describe("Mapbox map loads", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!);
  });

  const loads = (requests: string[]) => requests.filter((url) => url.endsWith("/map-sessions/v1")).length;

  test("a whole visit costs one map load: globe, pages, satellite, viewer map and upload map", async ({ page, mapbox }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await expect.poll(() => loads(mapbox.requests)).toBe(1);

    // Satellite on and off: a style change, not a new map. Its tiles are the map's own.
    await page.getByRole("button", { name: "Satellite view" }).click();
    await expect.poll(() => mapbox.requests.some((url) => url.includes("/v4/mapbox.satellite/"))).toBe(true);
    await page.getByRole("button", { name: "Satellite view" }).click();

    // To the collections and back, without reloading the page.
    await page.getByRole("link", { name: "Collections" }).first().click();
    await expect(page).toHaveURL(/\/collections$/);
    await page.getByRole("link", { name: "OddFramed home" }).click();
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();

    // A photo's small location map, for two photos in a row.
    await page.getByRole("link", { name: "Collections" }).first().click();
    await page.locator('a[href="/collections/lisbon"]').first().click();
    await page.locator('[id="p01"]').click();
    const viewer = page.getByRole("dialog");
    await viewer.getByRole("button", { name: /, show on a map$/ }).hover();
    await expect(viewer.locator(".mapboxgl-marker img")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await page.locator('[id="p02"]').click();
    await viewer.getByRole("button", { name: /, show on a map$/ }).hover();
    await expect(viewer.locator(".mapboxgl-marker img")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    // Placing an upload on the map.
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles([path.join(IMAGES, "arch-landscape.jpg")]);
    await page.getByRole("button", { name: /without a location, add (it|them)/ }).click();
    await expect(page.getByRole("dialog", { name: "Location of Arch landscape" }).locator(".mapboxgl-canvas")).toBeVisible();

    expect(loads(mapbox.requests)).toBe(1);
  });

  test("a page reload is a new map load (the browser starts over)", async ({ page, mapbox }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await page.reload();
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await expect.poll(() => loads(mapbox.requests)).toBe(2);
  });
});
