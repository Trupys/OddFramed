import { GlobeMap } from "@/components/map/GlobeMap";
import { MapEmptyHint } from "@/components/map/MapEmptyHint";
import { getGalleryData } from "@/lib/gallery-provider";
import { getSessionUser } from "@/lib/supabase/server";
import { GoogleLoginButton } from "@/components/auth/GoogleLoginButton";

export default async function Home({ searchParams }: { searchParams: Promise<{ auth_error?: string }> }) {
  const user = await getSessionUser();

  if (!user) {
    const { auth_error } = await searchParams;
    return (
      <div className="relative w-full h-(--stage-h) overflow-hidden bg-background">
        <div className="absolute inset-0 filter blur-xs opacity-60 pointer-events-none scale-105 transition-all duration-1000 z-0">
          <GlobeMap images={[]} />
        </div>

        <div className="absolute inset-0 z-10 flex flex-col items-center p-4 overflow-y-auto">
          <div className="my-auto bg-card/95 border border-border p-6 sm:p-8 md:p-12 rounded-2xl shadow-2xl flex flex-col items-center text-center max-w-xl w-full">
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-black mb-3 tracking-tight">OddFramed</h1>
            <p className="text-muted-foreground mb-6 md:mb-8 text-sm md:text-base">
              Your photos on a world map. Sign in with Google to upload, organise and see where every shot was taken.
            </p>

            <div className="w-full">
              <GoogleLoginButton />
            </div>
            {auth_error && (
              <p role="alert" className="mt-4 text-xs text-destructive font-medium">
                Sign-in didn&apos;t complete. Please try again.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { images } = await getGalleryData(user.id);
  const placed = images.filter((image) => image.location).length;

  return (
    <div className="relative">
      <GlobeMap images={images} />
      {placed === 0 && <MapEmptyHint hasPhotos={images.length > 0} />}
    </div>
  );
}
