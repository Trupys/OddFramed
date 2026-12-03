import { notFound, redirect } from "next/navigation";
import { getGalleryData, toCollectionOptions } from "@/lib/gallery-provider";
import { getSessionUser } from "@/lib/supabase/server";
import { getUserSettings } from "@/lib/settings";
import { SingleCollectionClient, type PhotoSort } from "@/components/collections/SingleCollectionClient";

interface CollectionPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams: Promise<{
    sort?: string | string[];
    photo?: string | string[];
  }>;
}

const SORTS: PhotoSort[] = ["newest", "oldest", "title", "camera"];

export async function generateMetadata({ params }: CollectionPageProps) {
  const { slug } = await params;
  const user = await getSessionUser();
  if (!user) return {};
  const { collections } = await getGalleryData(user.id);
  const collection = collections.find((c) => c.slug === slug);
  if (!collection) return { title: "Not found" };

  return {
    title: collection.title,
    description: collection.description,
  };
}

export default async function CollectionDetailPage({ params, searchParams }: CollectionPageProps) {
  const { slug } = await params;
  const { sort, photo } = await searchParams;
  const user = await getSessionUser();
  if (!user) {
    // Sign in first, then come back here (and to the photo, if a link named one).
    const here = `/collections/${encodeURIComponent(slug)}${typeof photo === "string" ? `?photo=${encodeURIComponent(photo)}` : ""}`;
    redirect(`/?next=${encodeURIComponent(here)}`);
  }

  const [{ collections }, settings] = await Promise.all([getGalleryData(user.id), getUserSettings(user.id)]);
  const collection = collections.find((c) => c.slug === slug);

  if (!collection) {
    notFound();
  }

  const sortBy = SORTS.find((s) => s === sort) ?? "newest";

  return (
    <div className="pt-10 pb-14">
      <div className="container mx-auto px-4 lg:px-8">
        <SingleCollectionClient
          key={collection.slug}
          initialImages={collection.images}
          sort={sortBy}
          collections={toCollectionOptions(collections)}
          gear={{ cameras: settings.cameras, lenses: settings.lenses }}
          map={{ cardFields: settings.mapCard, pinSize: settings.mapPinSize }}
        />
      </div>
    </div>
  );
}
