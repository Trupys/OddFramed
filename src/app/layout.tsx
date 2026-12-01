import type { Metadata } from "next";
import { Chelsea_Market } from "next/font/google";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { getSessionUser } from "@/lib/supabase/server";
import { getAccountSummary } from "@/lib/account";
import { getGalleryData } from "@/lib/gallery-provider";
import { paymentsAvailable } from "@/lib/stripe";
import "./globals.css";

const chelseaMarket = Chelsea_Market({
  variable: "--font-sans",
  weight: "400",
  // latin-ext covers Lithuanian and other European letters (ą, č, ę, ė, į, š, ų, ū, ž).
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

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
  const [account, gallery] = user
    ? await Promise.all([getAccountSummary(user), getGalleryData(user.id)])
    : [undefined, undefined];
  const collectionTitles = Object.fromEntries((gallery?.collections ?? []).map((c) => [c.slug, c.title]));

  return (
    <html lang="en" className={`${chelseaMarket.variable} antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <Header user={account} collectionTitles={collectionTitles} paymentsEnabled={paymentsAvailable()} />
        {/* Bottom space = the fixed footer's height, so it never covers content. */}
        <main className="flex-1 pb-(--footer-h)">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
