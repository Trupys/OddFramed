"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { usePathname, useParams, useRouter } from "next/navigation";
import { LogoMark } from "@/components/brand/LogoMark";
import dynamic from "next/dynamic";
import type { AccountSummary } from "@/types";
import { cn } from "@/lib/utils";
import { formatBytes, formatPhotoLimit, getStorageLimit, getPhotoLimit } from "@/lib/constants";
import { OPEN_PRICING_EVENT, OPEN_UPLOAD_EVENT } from "@/lib/ui-events";
import { useSystemThemeSync } from "@/lib/use-theme";
import { HardDrive, Upload, LogOut, Image as ImageIcon, Settings, Zap, LayoutGrid } from "lucide-react";

// Loaded on first open, so every page doesn't download the upload window's
// date picker and map (or the pricing window) up front.
const UploadModal = dynamic(() => import("@/components/upload/UploadModal").then((m) => m.UploadModal), { ssr: false });
const PricingModal = dynamic(() => import("@/components/pricing/PricingModal").then((m) => m.PricingModal), { ssr: false });

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

type HeaderProps = {
  /** The signed-in user with plan and usage, from the root layout. */
  user?: AccountSummary;
  /** slug -> title of the user's collections, from the root layout. */
  collectionTitles: Record<string, string>;
  /** False until Stripe is set up: paid plans then show "Coming soon". */
  paymentsEnabled: boolean;
  /** Title of the collection new uploads go to (Settings), if any. */
  defaultCollection?: string | null;
  /** Remove GPS from uploaded files (Settings). */
  stripLocation?: boolean;
};

/** Header titles for pages that aren't a collection. */
const PAGE_TITLES: Record<string, string> = { "/settings": "Settings", "/about": "About", "/pricing": "Plans", "/privacy": "Privacy", "/terms": "Terms" };

export function Header({ user, collectionTitles, paymentsEnabled, defaultCollection = null, stripLocation = true }: HeaderProps) {
  const pathname = usePathname();
  const params = useParams();
  const router = useRouter();
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  const [openedOnPath, setOpenedOnPath] = useState(pathname);

  // Automatically close profile menu & modals on page navigation
  if (openedOnPath !== pathname) {
    setOpenedOnPath(pathname);
    setIsMenuOpen(false);
    setIsUploadModalOpen(false);
    setIsPricingModalOpen(false);
  }

  // Close the profile menu on a click/tap anywhere outside it, or on Escape.
  // (Capture phase, so clicks on the Mapbox canvas count too.)
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (event: Event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMenuOpen(false);
    };
    window.addEventListener("pointerdown", handleClickOutside, true);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("pointerdown", handleClickOutside, true);
      window.removeEventListener("keydown", handleKey);
    };
  }, [isMenuOpen]);

  // Pages (empty states, Settings) can ask the header to open the upload or plans window.
  useEffect(() => {
    const openUpload = () => setIsUploadModalOpen(true);
    const openPricing = () => setIsPricingModalOpen(true);
    window.addEventListener(OPEN_UPLOAD_EVENT, openUpload);
    window.addEventListener(OPEN_PRICING_EVENT, openPricing);
    return () => {
      window.removeEventListener(OPEN_UPLOAD_EVENT, openUpload);
      window.removeEventListener(OPEN_PRICING_EVENT, openPricing);
    };
  }, []);

  // "System" theme: follow the device's light/dark switch while the site is open.
  useSystemThemeSync();

  const handleSignOut = async () => {
    // Loaded on demand: the Supabase browser library is only needed here.
    const { createClient } = await import("@/lib/supabase/client");
    await createClient().auth.signOut();
    setIsMenuOpen(false);
    router.replace("/");
    router.refresh();
  };

  const slug = typeof params?.slug === "string" ? safeDecode(params.slug) : null;
  const currentCollection = slug && collectionTitles[slug] ? { slug, title: collectionTitles[slug] } : null;

  const userStats = {
    plan: user?.plan || "free",
    storageUsed: user?.storageUsed || 0,
    photoCount: user?.photoCount || 0,
  };
  const storageLimit = getStorageLimit(userStats.plan);
  const photoLimit = getPhotoLimit(userStats.plan);

  const storagePercent = Math.min(100, Math.round((userStats.storageUsed / storageLimit) * 100));
  const photoPercent = Math.min(100, Math.round((userStats.photoCount / photoLimit) * 100));
  const pageTitle = PAGE_TITLES[pathname];
  const title = currentCollection ? currentCollection.title : pageTitle ?? "OddFramed";

  return (
    <header
      style={{
        borderColor: 'var(--header-border-color, var(--accent))',
        opacity: 'var(--header-border-opacity, 1)'
      }}
      className="sticky h-(--header-h) top-0 left-0 right-0 z-50 w-full border-b bg-background transition-colors duration-500"
    >
      <div className="container mx-auto px-4 lg:px-8 h-full">
        <div className="flex h-full items-center justify-between relative gap-3">
          <div className="flex-1 basis-0 sm:min-w-0 flex justify-start z-10 relative">
            {user ? (
              <div className="relative" ref={profileMenuRef}>
                <button
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  aria-haspopup="menu"
                  aria-expanded={isMenuOpen}
                  aria-label={`Account menu for ${user.name}`}
                  className="transition-transform hover:scale-105 flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 rounded-full group"
                >
                  {user.image ? (
                    // A plain <img>: the picture is either Google's or the user's own (R2), both already small.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.image}
                      alt=""
                      width={40}
                      height={40}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-full object-cover border-2 border-border shadow-sm bg-muted"
                    />
                  ) : (
                    <div className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-full bg-accent text-foreground flex items-center justify-center font-bold text-lg shadow-sm border-2 border-border">
                      {user.name?.[0]?.toUpperCase() || "U"}
                    </div>
                  )}
                  {user.name && (
                    // Hidden on narrow screens so it never runs into the title.
                    <span className="hidden md:inline-block text-base font-bold text-foreground tracking-tight truncate max-w-[10rem] xl:max-w-[14rem]">
                      {user.name}
                    </span>
                  )}
                </button>

                {/* Dropdown Menu */}
                {isMenuOpen && (
                  <div
                    role="menu"
                    className="absolute top-full left-0 mt-3 w-[min(20rem,calc(100vw-2rem))] max-h-[calc(100dvh-var(--header-h)-1rem)] overflow-y-auto bg-card border border-border rounded-xl shadow-xl z-50 origin-top-left"
                  >
                    <div className="p-4 border-b border-border bg-muted/30 min-w-0">
                      <p className="font-semibold text-foreground truncate">{user.name}</p>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">{user.email}</p>
                    </div>

                    {/* Storage Size & Image Count Usage Bars */}
                    <div className="p-4 border-b border-border flex flex-col gap-3.5">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex justify-between items-center gap-2 text-xs">
                          <span className="text-muted-foreground flex items-center gap-1.5 font-medium">
                            <HardDrive size={14} /> Storage
                          </span>
                          <span className="font-semibold text-right">
                            {formatBytes(userStats.storageUsed)} / {formatBytes(storageLimit)}
                          </span>
                        </div>
                        <div
                          className="w-full h-2 bg-muted rounded-full overflow-hidden"
                          role="progressbar"
                          aria-label="Storage used"
                          aria-valuenow={storagePercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={cn("h-full transition-all duration-300", storagePercent > 90 ? "bg-destructive" : "bg-foreground")}
                            style={{ width: `${storagePercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <div className="flex justify-between items-center gap-2 text-xs">
                          <span className="text-muted-foreground flex items-center gap-1.5 font-medium">
                            <ImageIcon size={14} /> Photos
                          </span>
                          <span className="font-semibold text-right">
                            {userStats.photoCount.toLocaleString("en-US")} / {formatPhotoLimit(photoLimit)} photos
                          </span>
                        </div>
                        <div
                          className="w-full h-2 bg-muted rounded-full overflow-hidden"
                          role="progressbar"
                          aria-label="Photos used"
                          aria-valuenow={photoPercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={cn("h-full transition-all duration-300", photoPercent > 90 ? "bg-destructive" : "bg-foreground")}
                            style={{ width: `${photoPercent}%` }}
                          />
                        </div>
                      </div>

                      {/* The plan sits with the limits it sets, and the way to raise them. */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                          {userStats.plan} plan
                        </span>
                        {userStats.plan !== 'ultra' && (
                          <button
                            role="menuitem"
                            onClick={() => { setIsMenuOpen(false); setIsPricingModalOpen(true); }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-border bg-card text-[11px] font-semibold text-foreground hover:border-foreground/50 transition-colors"
                          >
                            <Zap size={11} aria-hidden /> Upgrade
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-2 flex items-center justify-between gap-2">
                      <Link
                        role="menuitem"
                        href="/settings"
                        onClick={() => setIsMenuOpen(false)}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-sm text-foreground/75 hover:text-foreground rounded-md transition-colors font-medium"
                      >
                        <Settings size={14} /> Settings
                      </Link>
                      <button
                        role="menuitem"
                        onClick={handleSignOut}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-sm text-destructive/75 hover:text-destructive rounded-md transition-colors font-medium"
                      >
                        <LogOut size={14} /> Sign out
                      </button>
                    </div>
                  </div>
                )}

                {isUploadModalOpen && (
                  <UploadModal
                    isOpen={isUploadModalOpen}
                    onClose={() => setIsUploadModalOpen(false)}
                    onUploaded={() => router.refresh()}
                    defaultCollection={currentCollection?.title ?? defaultCollection ?? undefined}
                    stripLocation={stripLocation}
                    collectionTitles={Object.values(collectionTitles)}
                    paymentsEnabled={paymentsEnabled}
                    planLimit={{ plan: userStats.plan, photoLimit, photosLeft: Math.max(0, photoLimit - userStats.photoCount) }}
                  />
                )}

                {isPricingModalOpen && (
                  <PricingModal
                    isOpen={isPricingModalOpen}
                    onClose={() => setIsPricingModalOpen(false)}
                    currentPlan={userStats.plan}
                    paymentsEnabled={paymentsEnabled}
                  />
                )}
              </div>
            ) : (
              <Link href="/" className="text-foreground transition-opacity hover:opacity-80" aria-label="OddFramed home">
                <LogoMark className="h-9 w-9" />
              </Link>
            )}
          </div>

          {/* Title. Phones: the two sides share the leftover space equally, so the
              title sits in the middle of the screen (it only shrinks, and
              truncates, when there is no room left). From sm up: exactly
              centered, never wider than the room the side items leave. */}
          <div className="min-w-0 flex-initial text-center z-20 sm:flex-none sm:absolute sm:left-1/2 sm:-translate-x-1/2 sm:max-w-[calc(100%-26rem)] md:max-w-[calc(100%-30rem)] xl:max-w-[calc(100%-36rem)]">
            {user ? (
              <Link
                href={currentCollection ? "/collections" : "/"}
                aria-label={currentCollection ? `${title}, back to all collections` : pageTitle ? `${pageTitle}, back to the map` : "OddFramed home"}
                title={title}
                className="block transition-opacity hover:opacity-80"
              >
                <span className="block truncate text-lg sm:text-xl md:text-2xl font-bold uppercase tracking-tight">
                  {title}
                </span>
              </Link>
            ) : (
              // Signed out, the logo already links home: the name is just the name.
              <span className="block truncate text-lg sm:text-xl md:text-2xl font-bold uppercase tracking-tight">
                {title}
              </span>
            )}
          </div>

          <nav className="flex-1 basis-0 sm:min-w-0 flex justify-end items-center gap-0.5 sm:gap-1 md:gap-2 text-xs md:text-sm font-medium tracking-widest text-muted-foreground z-10">
            {/* Signed out on phones: balances the logo so the title stays centered. */}
            {!user && <span className="block w-9 sm:hidden" aria-hidden />}
            {/* Upload and Collections share one look: same lettering and height,
                a softly squared highlight on hover. Phones show icons only. */}
            {user && (
              <button
                onClick={() => setIsUploadModalOpen(true)}
                aria-label="Upload photos"
                className="inline-flex items-center gap-1.5 h-9 px-2 sm:px-3 rounded-md text-foreground/75 hover:text-foreground transition-colors shrink-0"
              >
                <Upload size={17} strokeWidth={2} className="sm:-mt-px" aria-hidden />
                <span className="hidden sm:inline">Upload</span>
              </button>
            )}
            {user && (
              <Link
                href="/collections"
                prefetch={true}
                aria-label="Collections"
                className={cn(
                  "inline-flex items-center h-9 px-2 sm:px-3 rounded-md transition-colors hover:text-foreground shrink-0",
                  pathname === "/collections" && "text-foreground"
                )}
              >
                <LayoutGrid size={18} strokeWidth={1.75} className="sm:hidden" aria-hidden />
                <span className="hidden sm:inline">Collections</span>
              </Link>
            )}
          </nav>
        </div>
      </div>
    </header>
  );
}
