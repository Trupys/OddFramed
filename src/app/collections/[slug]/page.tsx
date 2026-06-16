import { notFound } from "next/navigation";
import { getGalleryData } from "@/lib/gallery-provider";
import { Gallery } from "@/components/gallery/Gallery";

interface CollectionPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: CollectionPageProps) {
  const { slug } = await params;
  const { collections } = await getGalleryData();
  const collection = collections.find((c) => c.slug === slug);
  if (!collection) return { title: "Collection Not Found" };

  return {
    title: `${collection.title} | OddFramed`,
    description: collection.description,
  };
}

export default async function CollectionDetailPage({ params }: CollectionPageProps) {
  const { slug } = await params;
  const { collections } = await getGalleryData();
  const collection = collections.find((c) => c.slug === slug);

  if (!collection) {
    notFound();
  }

  return (
    <div className="pt-14 pb-14">
      <div className="container mx-auto px-4 lg:px-8">
        <Gallery images={collection.images} startAtTop={true} />
      </div>
    </div>
  );
}

export async function generateStaticParams() {
  const { collections } = await getGalleryData();
  return collections.map((collection) => ({
    slug: collection.slug,
  }));
}
