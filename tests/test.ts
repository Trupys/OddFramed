import { test as base, expect, type Browser, type BrowserContext, type BrowserContextOptions } from "@playwright/test";

export { expect };

/**
 * Playwright's `test`, with Mapbox answered locally: tests never reach a real
 * Mapbox server, so they never use up the account's map loads, satellite
 * tiles or place-name lookups. (The test build's token is a fake one too, see
 * playwright.config.ts.) Specs import `test` and `expect` from here.
 *
 * The answers are just enough for the map to work: a plain background style,
 * empty label tiles, grey satellite tiles and no place names (a test can
 * answer those itself with page.route, which comes first).
 * `mapbox.requests` lists every Mapbox address the page asked for.
 */
const GREY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoaGgAAAMEAYFL09IQAAAAAElFTkSuQmCC",
  "base64",
);

function style(dark: boolean) {
  return {
    version: 8,
    name: dark ? "test-dark" : "test-light",
    sources: {},
    glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    layers: [{ id: "background", type: "background", paint: { "background-color": dark ? "#1a1a1a" : "#e8e8e8" } }],
  };
}

function tileJson(id: string) {
  const raster = id === "mapbox.satellite";
  return {
    tilejson: "2.2.0",
    id,
    scheme: "xyz",
    minzoom: 0,
    maxzoom: raster ? 19 : 16,
    tiles: [`https://api.mapbox.com/v4/${id}/{z}/{x}/{y}.${raster ? "png" : "vector.pbf"}`],
  };
}

/** Answers every Mapbox request of this browser context locally; returns the list of addresses asked for. */
export async function stubMapbox(context: BrowserContext, requests: string[] = []): Promise<string[]> {
  await context.route(/^https:\/\/([a-z0-9-]+\.)*mapbox\.com\//, (route) => {
    const url = new URL(route.request().url());
    requests.push(url.origin + url.pathname);
    const path = url.pathname;
    const styleMatch = path.match(/^\/styles\/v1\/mapbox\/([a-z0-9-]+)$/);
    if (styleMatch) return route.fulfill({ json: style(styleMatch[1].startsWith("dark")) });
    const tileset = path.match(/^\/v4\/([a-z0-9.,_-]+)\.json$/);
    if (tileset) return route.fulfill({ json: tileJson(tileset[1]) });
    if (/^\/v4\/mapbox\.satellite\//.test(path)) return route.fulfill({ body: GREY_PNG, contentType: "image/png" });
    if (/^\/v4\//.test(path) || /^\/fonts\//.test(path)) {
      return route.fulfill({ body: Buffer.alloc(0), contentType: "application/x-protobuf" });
    }
    if (path.startsWith("/search/")) return route.fulfill({ json: { type: "FeatureCollection", features: [] } });
    // Usage events, map sessions and anything else.
    return route.fulfill({ status: 204, body: "" });
  });
  return requests;
}

/** A new browser context (e.g. a phone), with Mapbox answered locally like the test's own. */
export async function newContext(browser: Browser, options?: BrowserContextOptions): Promise<BrowserContext> {
  const context = await browser.newContext(options);
  await stubMapbox(context);
  return context;
}

export const test = base.extend<{ mapbox: { requests: string[] } }>({
  mapbox: [
    async ({ context }, use) => {
      await use({ requests: await stubMapbox(context) });
    },
    { auto: true },
  ],
});
