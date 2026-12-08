import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "../test";
import { loginAs, resetMock, settle } from "../helpers";

// Screenshot tests: they guard the design. Pages are rendered from the fixture
// data in tests/fixtures (served by tests/mock-supabase.mjs) and compared with
// the approved screenshots in tests/visual/__screenshots__.
//
// The map canvas (Mapbox tiles) changes whenever Mapbox updates its data, so it
// is masked by default. Set VISUAL_UNMASK_MAP=1 to compare it too.
const maskMap = !process.env.VISUAL_UNMASK_MAP;
const mapMask = (page: Page) => (maskMap ? [page.locator(".mapboxgl-canvas")] : []);
// The map, which loads at its own pace, stays out of the picture (windows and menus over it).
const hideMap = path.join(__dirname, "hide-map.css");
const IMAGES = path.join(__dirname, "..", "fixtures", "images");

test.beforeEach(async ({ page }) => {
  await resetMock();
  await page.route(/picsum\.photos/, (route) => route.abort());
});

async function waitForMap(page: Page) {
  await page.locator(".mapboxgl-canvas").first().waitFor();
  await settle(page);
  await page.waitForTimeout(2500); // tiles, globe projection, marker placement
}

test("privacy page", async ({ page }) => {
  await page.goto("/privacy");
  await settle(page);
  await expect(page).toHaveScreenshot("privacy.png", { fullPage: true });
});

// The public pages search engines show (besides the home page and Privacy).
for (const [address, name] of [
  ["/about", "about"],
  ["/pricing", "pricing"],
] as const) {
  test(`${name} page`, async ({ page }) => {
    await page.goto(address);
    await settle(page);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
  });
}

test("logged out: home shows the sign-in card over the map", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /with Google/ })).toBeVisible();
  await settle(page);
  await page.waitForTimeout(2500);
  await expect(page).toHaveScreenshot("home-logged-out.png", { mask: mapMask(page) });
});

test.describe("logged in", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await loginAs(context, baseURL!);
  });

  test("home: map with photo pins", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await waitForMap(page);
    await expect(page).toHaveScreenshot("home.png", { mask: mapMask(page) });
  });

  test("home: the menu choosing which collections the map shows", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".mapboxgl-marker").first()).toBeVisible();
    await waitForMap(page);
    await page.getByRole("button", { name: /Collections on the map/ }).click();
    await page.getByRole("group", { name: "Collections on the map" }).getByLabel("Tokyo").uncheck();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("home-collections-menu.png", { stylePath: hideMap });
  });

  test("settings", async ({ page }) => {
    await page.goto("/settings");
    await settle(page);
    await expect(page).toHaveScreenshot("settings.png", { fullPage: true });
  });

  test("dark theme", async ({ page }) => {
    expect((await page.request.patch("/api/settings", { data: { theme: "dark" } })).status()).toBe(200);
    await page.goto("/collections/lisbon");
    await settle(page);
    await expect(page).toHaveScreenshot("gallery-lisbon-dark.png", { fullPage: true });
  });

  test("profile menu: plan, storage and photo limits", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.getByRole("button", { name: /Test User/ }).click();
    await expect(page.getByText("11 / 100 photos")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("profile-menu.png", { stylePath: hideMap });
  });

  test("upload modal", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.getByRole("button", { name: "Upload photos" }).click();
    // "Drop photos here" with a mouse, "Add your photos" on touch screens.
    await expect(page.getByRole("button", { name: "Choose photos to upload" })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("upload-modal.png", { stylePath: hideMap });
  });

  test("upload: how to keep the location in photos", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.getByRole("button", { name: "How to keep the location" }).click();
    await expect(page.getByRole("dialog", { name: "Keep the location in your photos" })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("upload-location-help.png", { stylePath: hideMap });
  });

  test("upload: photos going into one collection, with the list of collections open", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.getByRole("button", { name: "Upload photos" }).click();
    await page.locator('input[type="file"]').setInputFiles(["exif-paris.jpg", "arch-landscape.jpg"].map((file) => path.join(IMAGES, file)));
    const dialog = page.getByRole("dialog", { name: "Upload photos" });
    await expect(dialog.locator('img[alt="Arch landscape"]')).toBeVisible({ timeout: 15_000 });
    await page.locator("#upload-batch-collection").click();
    await expect(page.getByRole("listbox", { name: "Collections" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("upload-collection-list.png", { stylePath: hideMap });
  });

  test("pricing modal", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.getByRole("button", { name: /Test User/ }).click();
    await page.getByRole("menuitem", { name: "Upgrade" }).click();
    await expect(page.getByText("Upgrade Storage & Limits")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("pricing-modal.png", { stylePath: hideMap });
  });

  test("collections index", async ({ page }) => {
    await page.goto("/collections");
    await settle(page);
    for (const slug of ["lisbon", "iceland", "tokyo", "travels"]) {
      const card = page.locator(`a[href="/collections/${slug}"]`).first().locator("..");
      await expect(card).toHaveScreenshot(`collection-card-${slug}.png`);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("collections.png", { fullPage: true });
  });

  test("collection card: rename form", async ({ page }) => {
    await page.goto("/collections");
    await settle(page);
    const card = page.locator('a[href="/collections/lisbon"]').first().locator("..");
    await card.hover();
    await card.getByTitle("Edit collection name").click();
    await expect(card.locator('input[type="text"]')).toHaveValue("Lisbon");
    await expect(card).toHaveScreenshot("collection-card-rename.png");
  });

  for (const [slug, title] of [
    ["lisbon", "Lisbon"],
    ["iceland", "Iceland"],
    ["travels", "Travels"],
  ] as const) {
    test(`gallery: ${slug}`, async ({ page }) => {
      await page.goto(`/collections/${slug}`);
      await expect(page.locator("header")).toContainText(title);
      await settle(page); // only its photos: the map is on the home page
      await expect(page).toHaveScreenshot(`gallery-${slug}.png`, { fullPage: true });
    });
  }

  test("viewer: deleting a photo asks in a pop-up", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.locator('[id="p01"]').click();
    await expect(page.getByRole("heading", { name: "Alfama Rooftops" })).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("alertdialog", { name: "Delete this photo?" })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot("viewer-delete.png", { mask: [page.locator("[data-taken]")], stylePath: hideMap });
  });

  test("viewer: view and edit mode", async ({ page }) => {
    await page.goto("/collections/lisbon");
    await settle(page);
    await page.locator('[id="p01"]').click();
    await expect(page.getByRole("heading", { name: "Alfama Rooftops" })).toBeVisible();
    await page.waitForTimeout(1000);
    // "Taken" includes the time, shown in the computer's time zone.
    await expect(page).toHaveScreenshot("viewer-alfama.png", { mask: [page.locator("[data-taken]")], stylePath: hideMap });

    await page.getByRole("button", { name: /Edit Parameters/ }).click();
    await expect(page.getByText("Edit Photo Parameters")).toBeVisible();
    await page.waitForTimeout(400);
    // The date and time are shown in the computer's time zone; mask them.
    await expect(page).toHaveScreenshot("viewer-edit.png", { mask: [page.locator('input[type="datetime-local"]')], stylePath: hideMap });
  });
});
