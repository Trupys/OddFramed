import { GlobeMap } from "@/components/map/GlobeMap";
import { MapEmptyHint } from "@/components/map/MapEmptyHint";
import { getGalleryData } from "@/lib/gallery-provider";
import { getSessionUser } from "@/lib/supabase/server";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { AppPreview } from "@/components/auth/AppPreview";
import { getSignInMethods } from "@/lib/auth-methods";
import { cookies } from "next/headers";
import { RETURNING_COOKIE, safeNextPath } from "@/lib/next-path";
import { getUserSettings } from "@/lib/settings";
import { homeData } from "@/lib/site";
import { FREE_PLAN_NOTE } from "@/lib/plans";
import { JsonLd } from "@/components/seo/JsonLd";

// The one address search engines should show for the home page (not /?next=…).
export const metadata = { alternates: { canonical: "/" } };

export default async function Home({ searchParams }: { searchParams: Promise<{ auth_error?: string; next?: string }> }) {
  const user = await getSessionUser();

  if (!user) {
    const [{ auth_error, next }, methods, cookieStore] = await Promise.all([searchParams, getSignInMethods(), cookies()]);
    const nextPath = safeNextPath(typeof next === "string" ? next : undefined);
    // Sign-in screen: the form on the left, the site in action on the right
    // (stacked on phones). Scrolls inside itself on short screens.
    return (
      <div className="min-h-(--stage-h) wide:h-(--stage-h) grid wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] bg-background">
        <JsonLd data={homeData(FREE_PLAN_NOTE)} />
        {/* my-auto (not items-center): when the form is taller than a short
            screen, it scrolls from its top instead of being cut off. */}
        <div className="flex flex-col px-5 sm:px-8 pt-8 pb-10 wide:py-[clamp(1rem,3dvh,1.5rem)] wide:overflow-y-auto">
          <div className="my-auto mx-auto w-full max-w-sm">
            <SignInPanel
              authError={Boolean(auth_error)}
              providers={methods.providers}
              email={methods.email}
              next={nextPath === "/" ? undefined : nextPath}
              returning={cookieStore.has(RETURNING_COOKIE)}
            />
          </div>
        </div>
        <div className="flex items-center justify-center px-6 sm:px-10 pt-4 pb-14 wide:py-8 lg:px-14 wide:overflow-hidden bg-muted/30 wide:border-l border-border/60">
          <AppPreview />
        </div>
      </div>
    );
  }

  const [{ images, collections }, settings] = await Promise.all([getGalleryData(user.id), getUserSettings(user.id)]);
  const placed = images.filter((image) => image.location).length;
  // The collections with photos on the map, for the map's menu.
  const mapCollections = collections
    .map((c) => ({ slug: c.slug, title: c.title, count: c.images.filter((image) => image.location).length }))
    .filter((c) => c.count > 0)
    .sort((a, b) => a.title.localeCompare(b.title));

  return (
    <div className="relative">
      <GlobeMap images={images} collections={mapCollections} cardFields={settings.mapCard} pinSize={settings.mapPinSize} />
      {placed === 0 && <MapEmptyHint hasPhotos={images.length > 0} />}
    </div>
  );
}
