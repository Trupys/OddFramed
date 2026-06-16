import { getGalleryData } from "@/lib/gallery-provider";
import { CollectionCard } from "@/components/collections/CollectionCard";

export const metadata = {
  title: "Collections | OddFramed",
  description: "Curated photography collections exploring brutalism, nature, and urban life.",
};

export default async function CollectionsPage() {
  const { collections } = await getGalleryData();

  return (
    <div className="pt-24 pb-24">
      <div className="container mx-auto px-12 sm:px-6 lg:px-8">
        <div className="group/list grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-32 gap-y-48">
          {collections.map((collection) => (
            <CollectionCard key={collection.id} collection={collection} />
          ))}
        </div>
      </div>
    </div>
  );
}
