import { GlobeMap } from "@/components/map/GlobeMap";
import { getGalleryData } from "@/lib/gallery-provider";

export default async function Home() {
  const { images } = await getGalleryData();
  
  return (
    <GlobeMap images={images} />
  );
}
