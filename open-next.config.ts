import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Pages are rendered per request for the signed-in user; only a few public
// pages (Privacy, Terms, robots.txt, the sitemap…) are built ahead. Those are
// served from the site's own files: nothing is revalidated, so no R2 cache,
// queue or tag cache is needed.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
