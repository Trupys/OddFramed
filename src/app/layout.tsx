import type { Metadata } from "next";
import { Chelsea_Market, Fraunces, IBM_Plex_Mono, Inter } from "next/font/google";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { getSessionUser } from "@/lib/supabase/server";
import { getAccountSummary } from "@/lib/account";
import { getGalleryData } from "@/lib/gallery-provider";
import { getUserSettings } from "@/lib/settings";
import { DEFAULT_SETTINGS, THEME_SCRIPT } from "@/lib/settings-shared";
import { paymentsAvailable } from "@/lib/stripe";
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

export const metadata: Metadata = {
  title: "OddFramed",
  description: "Your photos on a world map. Upload, organise into collections and see where every shot was taken.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getSessionUser();

  // The header needs the account limits and the current collection's title.
  const [account, gallery, settings] = user
    ? await Promise.all([getAccountSummary(user), getGalleryData(user.id), getUserSettings(user.id)])
    : [undefined, undefined, DEFAULT_SETTINGS];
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
