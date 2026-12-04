import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, SITE_URL } from "@/lib/site";

/** Only the public pages are worth indexing; everything else is per account. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: PUBLIC_PAGES.map((page) => page.path),
      disallow: ["/api/", "/auth/", "/collections", "/settings"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
