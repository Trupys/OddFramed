import type { Metadata, Viewport } from "next";
import { Chelsea_Market, Fraunces, IBM_Plex_Mono, Inter } from "next/font/google";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { getSessionUser } from "@/lib/supabase/server";
import { getAccountSummary } from "@/lib/account";
import { getGalleryData } from "@/lib/gallery-provider";
import { getUserSettings } from "@/lib/settings";
import { DEFAULT_SETTINGS, THEME_BACKGROUND, THEME_SCRIPT } from "@/lib/settings-shared";
import { paymentsAvailable } from "@/lib/stripe";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/site";
import "./globals.css";

const chelseaMarket = Chelsea_Market({
  variable: "--font-chelsea",
  weight: "400",
  // latin-ext covers Lithuanian and other European letters (ą, č, ę, ė, į, š, ų, ū, ž).
  subsets: ["latin", "latin-ext"],
  display: "swap",
});
// Other site fonts (Settings -> Appearance). Not preloaded: a browser only
// downloads the one the page actually uses.
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"], display: "swap", preload: false });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin", "latin-ext"], display: "swap", preload: false });
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  weight: ["400", "500", "700"],
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
});
const FONT_VARIABLES = [chelseaMarket, inter, fraunces, plexMono].map((f) => f.variable).join(" ");

/**
 * The browser tab's icon in the theme the user chose: a dark mark on light
 * pages, a light one on dark pages, or (following the device) one that
 * switches by itself. public/favicon.ico is for browsers without SVG icons.
 */
const TAB_ICON = {
  light: "/icons/favicon-light.svg",
  dark: "/icons/favicon-dark.svg",
  system: "/icons/favicon.svg",
} as const;

/**
 * Raise this whenever the logo changes. Google (and browsers) keep a site's
 * icon by its address for weeks, so the same address kept showing the old
 * logo in search results; a new address makes them fetch the new one.
 */
const ICON_VERSION = "2";
const versioned = (url: string) => `${url}?v=${ICON_VERSION}`;

// Listing the icons here replaces Next.js's app/apple-icon.png convention, so
// the home-screen icon is listed too. The link preview picture comes from
// app/opengraph-image.jpg.
export async function generateMetadata(): Promise<Metadata> {
  const user = await getSessionUser();
  const theme = user ? (await getUserSettings(user.id)).theme : "system";
  return {
    ...METADATA,
    icons: {
      icon: [
        { url: versioned("/favicon.ico"), sizes: "48x48" },
        // Google's search results use a square icon in a multiple of 48 px.
        { url: versioned("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
        { url: versioned(TAB_ICON[theme]), type: "image/svg+xml" },
      ],
      apple: [{ url: versioned("/icons/apple-touch-icon.png"), sizes: "180x180" }],
    },
  };
}

const METADATA: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} · ${SITE_TAGLINE}`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["photo map", "photos on a map", "travel photo map", "photo locations", "map of my photos", "photo collections", "EXIF location"],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: `${SITE_NAME} · ${SITE_TAGLINE}`, description: SITE_DESCRIPTION },
};

/** The browser's bars take the colour of the theme the user chose (or the device's). */
export async function generateViewport(): Promise<Viewport> {
  const user = await getSessionUser();
  const theme = user ? (await getUserSettings(user.id)).theme : "system";
  if (theme !== "system") return { themeColor: THEME_BACKGROUND[theme] };
  return {
    themeColor: [
      { media: "(prefers-color-scheme: light)", color: THEME_BACKGROUND.light },
      { media: "(prefers-color-scheme: dark)", color: THEME_BACKGROUND.dark },
    ],
  };
}

/** Signed out there are no settings yet: follow the device's light/dark mode. */
const SIGNED_OUT_SETTINGS = { ...DEFAULT_SETTINGS, theme: "system" as const };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getSessionUser();

  // The header needs the account limits and the current collection's title.
  const [account, gallery, settings] = user
    ? await Promise.all([getAccountSummary(user), getGalleryData(user.id), getUserSettings(user.id)])
    : [undefined, undefined, SIGNED_OUT_SETTINGS];
  const collectionTitles = Object.fromEntries((gallery?.collections ?? []).map((c) => [c.slug, c.title]));

  return (
    // data-theme / data-font come from the user's settings. "system" is
    // resolved by THEME_SCRIPT before the first paint, so there's no flash.
    <html
      lang="en"
      data-theme={settings.theme}
      data-font={settings.font}
      className={`${FONT_VARIABLES} antialiased${settings.theme === "dark" ? " dark" : ""}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <Header
          user={account}
          collectionTitles={collectionTitles}
          paymentsEnabled={paymentsAvailable()}
          defaultCollection={settings.defaultCollection ? collectionTitles[settings.defaultCollection] ?? null : null}
          stripLocation={settings.stripLocation}
        />
        {/* Bottom space = the fixed footer's height, so it never covers content. */}
        <main className="flex-1 pb-(--footer-h)">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
