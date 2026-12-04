import type { Metadata } from "next";

/** The public address of the site, for links in previews, the sitemap and robots.txt. */
export const SITE_URL = "https://www.oddframed.com";
export const SITE_NAME = "OddFramed";
/** What the site is, in a few words: the home page's title after the name. */
export const SITE_TAGLINE = "Your photos on a map";
export const SITE_DESCRIPTION =
  "Your photos on a map. Upload them, sort them into collections and see where every shot was taken.";
export const INSTAGRAM_URL = "https://www.instagram.com/oddframed";
/** The words for the link preview picture (the same as app/opengraph-image.alt.txt). */
const PREVIEW_IMAGE_ALT = "OddFramed: your photos pinned on a map of Europe, with one photo’s camera details shown.";

/**
 * The pages anyone can read, in the order search engines should value them.
 * The sitemap, robots.txt and the links between these pages come from here.
 */
export const PUBLIC_PAGES = [
  { path: "/", name: SITE_NAME, changeFrequency: "weekly", priority: 1 },
  { path: "/about", name: "About", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pricing", name: "Plans", changeFrequency: "monthly", priority: 0.7 },
  { path: "/privacy", name: "Privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", name: "Terms", changeFrequency: "yearly", priority: 0.3 },
] as const;

/**
 * Title, description, address and link preview of a public page. Its address
 * is the one search engines should show (no ?query or other copies).
 */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const fullTitle = `${title} · ${SITE_NAME}`;
  // A page's own link preview replaces the site's, so it names the site's picture (app/opengraph-image.jpg) again.
  const images = [{ url: "/opengraph-image.jpg", width: 1200, height: 630, alt: PREVIEW_IMAGE_ALT }];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, title: fullTitle, description, url: path, images },
    twitter: { card: "summary_large_image", title: fullTitle, description, images },
  };
}

/** "OddFramed › About": tells search engines where a page sits on the site. */
export function breadcrumbData(name: string, path: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name, item: `${SITE_URL}${path}` },
    ],
  };
}

/**
 * What the home page is, for search engines: the site and its name (shown
 * above the result), who runs it with its logo, and the app with its free plan.
 */
export function homeData(freePlan: string) {
  const organization = `${SITE_URL}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        alternateName: ["Odd Framed", "oddframed.com"],
        description: SITE_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": organization },
      },
      {
        "@type": "Organization",
        "@id": organization,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        logo: { "@type": "ImageObject", url: `${SITE_URL}/icons/icon-512.png`, width: 512, height: 512 },
        sameAs: [INSTAGRAM_URL],
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        description: SITE_DESCRIPTION,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Any (in a web browser)",
        browserRequirements: "Requires JavaScript",
        offers: { "@type": "Offer", name: "Free plan", price: "0", priceCurrency: "USD", description: freePlan },
        publisher: { "@id": organization },
      },
    ],
  };
}
