import path from "node:path";
import { readFileSync } from "node:fs";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import Stripe from "stripe";
import exifr from "exifr";
import {
  MOCK_R2,
  OTHER_USER,
  OWNER,
  loginAs,
  mockState,
  putR2Object,
  r2ObjectExists,
  resetMock,
  seedRows,
  settle,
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
type SettingsRow = { theme: string; font: string; display_name: string | null; avatar_key: string | null; cameras: string[]; lenses: string[]; default_collection: string | null; strip_location: boolean };
const ownerSettings = async () =>
  ((await mockState()) as unknown as { user_settings: (SettingsRow & { user_id: string })[] }).user_settings.find((r) => r.user_id === OWNER.id)!;
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();

/** A real JPEG padded past the backup route's 4 MB limit (decoders ignore the padding). */
function bigJpeg() {
  return Buffer.concat([readFileSync(path.join(IMAGES, "arch-landscape.jpg")), Buffer.alloc(5 * 1024 * 1024)]);
}

test.describe("signed out", () => {
  test("photo pages send visitors to the sign-in card", async ({ page }) => {
    for (const url of ["/collections", "/collections/lisbon"]) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible();
    }
  });

  test("sign-in screen: sign in or create an account, with a preview of the site", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await page.getByRole("tab", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign up with Google" })).toBeVisible();
    await expect(page.getByRole("figure", { name: /preview of OddFramed/ })).toBeVisible();
  });

  test("sign-in shows every method switched on in Supabase, including an email link", async ({ page }) => {
    await page.goto("/");
    // The mock has Google, Apple, GitHub and email switched on.
    await expect(page.getByRole("button", { name: "Continue with Apple" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Microsoft" })).toHaveCount(0); // not switched on

    await page.getByLabel("Email address").fill("not-an-email");
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();

    await page.getByLabel("Email address").fill("Photographer@example.com");
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    await expect(page.getByText("Photographer@example.com")).toBeVisible();
    const links = ((await mockState()) as unknown as { magic_links: { email: string; redirect_to: string }[] }).magic_links;
    expect(links).toEqual([{ email: "Photographer@example.com", redirect_to: expect.stringMatching(/\/auth\/callback$/) }]);
  });

  test("APIs refuse anonymous requests", async ({ request }) => {
    expect((await request.post("/api/upload/presign", { data: { fileName: "a.jpg", fileSize: 10 } })).status()).toBe(401);
    expect((await request.post("/api/collections", { data: { title: "Hack" } })).status()).toBe(401);
    expect((await request.delete("/api/photos/p01")).status()).toBe(401);
  });

  test("failed sign-in returns to this site only", async ({ request }) => {
    const res = await request.get("/auth/callback?code=bad&next=//evil.example", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const location = new URL(res.headers()["location"]);
    expect(location.hostname).not.toBe("evil.example");
    expect(location.pathname + location.search).toBe("/?auth_error=true");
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
    await expect(page.getByText("11 / 20 photos")).toBeVisible();
    await expect(page.getByText("647.46 KB / 200 MB")).toBeVisible();
  });

  test("upload reads GPS and camera data from the photo and saves it", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));

    await page.locator('img[alt="exif-paris"]').locator("..").click(); // the tile (its hover overlay takes the click)
    await expect(page.getByPlaceholder("e.g. 35.6895, 139.6917")).toHaveValue("48.8584, 2.2945");
    await page.getByPlaceholder("Name this photo").fill("Eiffel at dusk");
    await page.getByPlaceholder("New collection (default)").fill("Kelionė į Paryžių");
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
    await expect(page.getByText("12 / 20 photos")).toBeVisible();
  });

  test("a photo without GPS keeps an empty location (no invented 20, 0)", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "arch-landscape.jpg"));
    await page.locator('img[alt="arch-landscape"]').locator("..").click(); // the tile (its hover overlay takes the click)
    await page.waitForTimeout(3000); // let the mini map load and settle
    await expect(page.getByPlaceholder("e.g. 35.6895, 139.6917")).toHaveValue("");
    await page.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByText("Missing Locations")).toBeVisible();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const saved = (await ownerPhotos()).find((p) => p.title === "arch-landscape")!;
    expect(saved.latitude).toBeNull();
    expect(saved.longitude).toBeNull();
  });

  test("location is read from WebP, PNG and XMP-only photos", async ({ page }) => {
    await page.goto("/collections");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["webp-gps.webp", "png-gps.png", "xmp-gps.jpg"].map((f) => path.join(IMAGES, f)));
    for (const name of ["webp-gps", "png-gps", "xmp-gps"]) await expect(page.locator(`img[alt="${name}"]`)).toBeVisible();
    await expect(page.getByText(/missing location/)).toHaveCount(0);
    await page.getByRole("button", { name: /Upload All/ }).click();
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 15_000 });

    const photos = await ownerPhotos();
    const expected = {
      "webp-gps": { lat: 54.6872, lng: 25.2797, camera: "FUJIFILM X-T5", ext: ".webp" },
      "png-gps": { lat: 54.8985, lng: 23.9036, camera: "Apple iPhone 15 Pro", ext: ".png" },
      "xmp-gps": { lat: 55.707, lng: 21.135, camera: "SONY ILCE-7M4", ext: ".jpg" },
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
    for (const name of ["canon-r6", "canon-r5", "iphone", "scan"]) await expect(page.locator(`img[alt="${name}"]`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click(); // the TIFF scan has no location
    await expect(page.getByRole("heading", { name: "Upload Photos" })).toBeHidden({ timeout: 30_000 });

    const photos = await ownerPhotos();
    const byTitle = (title: string) => photos.find((p) => p.title === title)!;

    // DNG: preview turned upright (camera held sideways), all settings kept.
    expect(byTitle("canon-r6")).toMatchObject({
      camera: "Canon EOS R6",
      lens: "RF 24-70mm F2.8 L IS USM",
      aperture: "2.8",
      shutter_speed: "1/250",
      iso: "400",
      width: 1200,
      height: 1800,
    });
    expect(Math.abs(Number(byTitle("canon-r6").latitude) - 55.3036)).toBeLessThan(1e-3);
    expect(String(byTitle("canon-r6").taken_at)).toMatch(/^2025-08-15T/);

    // CR3: Canon's own metadata boxes.
    expect(byTitle("canon-r5")).toMatchObject({ camera: "Canon EOS R5", iso: "400", width: 1800, height: 1200 });
    expect(Math.abs(Number(byTitle("canon-r5").longitude) - 24.9343)).toBeLessThan(1e-3);

    // New cameras and lenses went into the camera bag automatically.
    const bag = await ownerSettings();
    expect(bag.cameras).toEqual(expect.arrayContaining(["Canon EOS R50", "Canon EOS R6", "Canon EOS R5"]));
    expect(bag.lenses).toContain("RF 24-70mm F2.8 L IS USM");

    // HEIC (iPhone) and TIFF: decoded and saved as JPEG.
    expect(Math.abs(Number(byTitle("iphone").latitude) - 48.8584)).toBeLessThan(1e-3);
    expect(byTitle("iphone")).toMatchObject({ camera: "Canon EOS R50", width: 600, height: 400 });
    expect(byTitle("scan").latitude).toBeNull();

    for (const title of ["canon-r6", "canon-r5", "iphone", "scan"]) {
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

  test("the free plan's photo limit blocks uploads and offers an upgrade", async ({ page }) => {
    await seedRows(
      "photos",
      Array.from({ length: 9 }, (_, i) => ({
        id: `fill-${i}`,
        user_id: OWNER.id,
        title: `Filler ${i}`,
        file_name: "f.jpg",
        file_size: 1000,
        r2_key: `photos/${OWNER.id}/fill-${i}.jpg`,
        public_url: "http://127.0.0.1:54329/images/arch-landscape.jpg",
        collection_slug: "lisbon",
        created_at: "2026-01-01T00:00:00Z",
      })),
    );
    await page.goto("/collections");
    await openProfileMenu(page);
    await expect(page.getByText("20 / 20 photos")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, "exif-paris.jpg"));
    await page.getByRole("button", { name: /Upload All/ }).click();

    await expect(page.getByText(/limit is 20 photos/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Upgrade" }).last()).toBeVisible();
    expect(await ownerPhotos()).toHaveLength(20);
    expect((await mockState()).objects).toHaveLength(0); // nothing was stored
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

    await page.locator("select").selectOption("oldest");
    await expect(page).toHaveURL(/sort=oldest/);
    await expect.poll(ids).toEqual(["p04", "p05", "p06"]);

    await page.locator("select").selectOption("title");
    await expect(page).toHaveURL(/sort=title/);
    await expect.poll(ids).toEqual(["p06", "p04", "p05"]); // Akureyri, Harpa, Reynisfjara

    await page.goto("/collections/lisbon?sort=camera");
    expect((await ids()).at(-1)).toBe("p03"); // no camera -> last
  });

  test("editing a photo keeps its original date taken", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p04"]').click();
    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await expect(page.locator('input[type="date"]')).toHaveValue("2026-03-01");
    await page.locator("input[type=text]").first().fill("Harpa Concert Hall");
    await page.getByRole("button", { name: /Save Parameters/ }).click();
    await expect(page.getByText("Edit Photo Parameters")).toBeHidden();

    const p04 = (await mockState()).photos.find((p) => p.id === "p04")!;
    expect(p04.title).toBe("Harpa Concert Hall");
    expect(Date.parse(String(p04.taken_at))).toBe(Date.parse("2026-03-01T12:00:00Z"));
    expect(p04.camera).toBe("Canon EOS R50");
    expect(p04.lens).toBe("RF-S 18-45mm");
  });

  test("viewer shows Unknown for missing camera data, never made-up values", async ({ page }) => {
    await page.goto("/collections/iceland");
    await page.locator('[id="p05"]').click();
    await expect(page.getByRole("heading", { name: "Reynisfjara" })).toBeVisible();
    await expect(page.getByText("ƒ/1.8")).toHaveCount(0);
    await expect(page.getByText("1/1000s")).toHaveCount(0);
    await expect(page.getByText("Unknown")).toHaveCount(5);
  });

  test("deleting a photo removes it and frees its storage", async ({ page }) => {
    const before = Number((await ownerRow()).storage_used);
    await page.goto("/collections/iceland");
    await page.locator('[id="p05"]').click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: /Delete/ }).click();
    await expect(page.locator('[id="p05"]')).toHaveCount(0);
    expect((await mockState()).photos.find((p) => p.id === "p05")).toBeUndefined();
    expect(Number((await ownerRow()).storage_used)).toBe(before - 42000);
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
    await expect(page.locator('img[alt="arch-landscape"]')).toBeVisible();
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
    const pill = page.locator("select").locator("..");
    const [pillBox, selectBox] = [await pill.boundingBox(), await page.locator("select").boundingBox()];
    // The (invisible) menu covers the entire pill, including the "Sort:" label and icons.
    expect(selectBox!.width).toBeGreaterThanOrEqual(pillBox!.width - 2); // inside its 1px border
    expect(selectBox!.height).toBeGreaterThanOrEqual(pillBox!.height - 2);
    expect(Math.abs(selectBox!.x - pillBox!.x)).toBeLessThanOrEqual(1);
    let navigations = 0;
    page.on("request", (r) => { if (r.isNavigationRequest() || r.url().includes("_rsc")) navigations++; });
    await page.locator("select").selectOption("title");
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
    await expect(page).toHaveURL(/\/collections\/[a-z-]+#.+/);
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

    await page.getByRole("button", { name: "Use Google photo" }).click();
    await saved(page);
    await expect(avatar).toHaveCount(0);
    expect((await mockState()).objects).not.toContain(`photo-storage/${key}`);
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
    await page.locator('img[alt="arch-landscape"]').locator("..").click();
    await expect(page.getByPlaceholder("New collection (default)")).toHaveValue("Iceland");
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
      await page.locator('img[alt="exif-paris"]').locator("..").click();
      await page.getByPlaceholder("Name this photo").fill(title);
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
    await expect(page.locator('img[alt="big-photo"]')).toBeVisible();
    await page.getByRole("button", { name: /Upload All/ }).click();
    await page.getByRole("button", { name: "Proceed Anyway" }).click();

    await expect(page.getByText(/Couldn't reach photo storage/)).toBeVisible({ timeout: 15_000 });
    expect((await ownerPhotos()).some((p) => p.title === "arch-landscape")).toBe(true); // went through the server
    expect((await ownerPhotos()).some((p) => p.title === "big-photo")).toBe(false);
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
    await expect(page.getByText("0 / 20 photos")).toBeVisible();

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
    await putR2Object(pending, "1234567");
    const body = { r2Key: pending, fileName: "manual.jpg", title: "Manual", fileSize: 1, publicUrl: "https://evil.example/x.jpg" };

    const first = await page.request.post("/api/upload/commit", { data: body });
    expect(first.status()).toBe(200);
    const photo = (await first.json()).photo;
    expect(photo.file_size).toBe(7);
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

  test("a rejected upload is removed from uploads/", async ({ page }) => {
    const pending = `uploads/${OWNER.id}/bad.jpg`;
    await putR2Object(pending, "1234567", "image/svg+xml");
    const res = await page.request.post("/api/upload/commit", { data: { r2Key: pending, title: "Bad" } });
    expect(res.status()).toBe(400);
    expect(await r2ObjectExists(pending)).toBe(false);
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
      extraHTTPHeaders: { "x-real-ip": ip },
      storageState: { cookies: [{ ...verifierCookie(baseURL), domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const }], origins: [] },
    });
    const res = await ctx.get(`/auth/callback?code=newuser-${n}`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(new URL(res.headers()["location"]).pathname).toBe("/");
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
