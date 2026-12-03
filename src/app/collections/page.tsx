import { redirect } from "next/navigation";
import { getGalleryData } from "@/lib/gallery-provider";
import { getSessionUser } from "@/lib/supabase/server";
import { CollectionsClient } from "@/components/collections/CollectionsClient";

export const metadata = {
  title: "Collections",
  description: "Your photo collections on OddFramed.",
};

export default async function CollectionsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/?next=/collections");

  const { collections } = await getGalleryData(user.id);

  return (
    <div className="pt-12 pb-20">
      <div className="container mx-auto px-6 lg:px-8">
        <CollectionsClient initialCollections={collections} />
      </div>
    </div>
  );
}
