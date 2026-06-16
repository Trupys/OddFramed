import { createClient } from '@supabase/supabase-js';
import { ImageData, Collection } from "@/types";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  {
    global: {
      fetch: (url, options) => {
        return fetch(url, {
          ...options,
          signal: AbortSignal.timeout(2000)
        });
      }
    }
  }
);

let isOffline = false;
let offlineTimeout: NodeJS.Timeout | null = null;

export async function getGalleryData(): Promise<{ images: ImageData[]; collections: Collection[] }> {
  if (isOffline) {
    return { images: [], collections: [] };
  }

  let nuotraukos;
  let error;
  try {
    const res = await Promise.race([
      supabase.from('Nuotraukos').select('*'),
      new Promise<any>((_, reject) => setTimeout(() => reject(new Error('Timeout')), 2000))
    ]);
    nuotraukos = res.data;
    error = res.error;
  } catch (err) {
    error = err;
  }

  if (error || !nuotraukos) {
    isOffline = true;
    if (offlineTimeout) clearTimeout(offlineTimeout);
    offlineTimeout = setTimeout(() => { isOffline = false; }, 60000);
    return { images: [], collections: [] };
  }

  const images: ImageData[] = nuotraukos.map((n: any) => {
    let lat = 0, lng = 0;
    const parts = n.vieta.split(',').map((p: string) => parseFloat(p.trim()));
    lat = parts[0] || 0;
    lng = parts[1] || 0;

    return {
      id: String(n.id),
      title: n.pavadinimas || "Untitled",
      description: n.aprasymas || "",
      about: n.apie || "",
      src: n.nuoroda,
      width: 2000,
      height: 1333,
      blurDataURL: n.nuoroda_pre,
      metadata: {
        camera: n.kamera || "Unknown",
        lens: n.lesis || "",
        aperture: n.aperture || "f/unknown",
        shutterSpeed: n.shutter || "unknown",
        iso: String(n.iso || "unknown")
      },
      location: { lat, lng, name: n.vieta_pavadinimas || "" },
      collectionSlug: n.kolekcija || "general"
    };
  });

  const mockPhotos: ImageData[] = Array.from({ length: 15 }).map((_, i) => {
    const isPortrait = i % 3 === 0;
    const w = isPortrait ? 800 : 1200;
    const h = isPortrait ? 1200 : 800;
    return {
      id: `mock-${i}`,
      title: `Mock Photo ${i + 1}`,
      description: "This is a beautiful mock photo generated for testing the masonry layout.",
      about: "Captured on a lovely afternoon to fill the gallery.",
      src: `https://picsum.photos/${w}/${h}?random=${i}`,
      width: w,
      height: h,
      metadata: {
        camera: "Mock Camera DSLR",
        lens: "50mm f/1.8",
        aperture: "1.8",
        shutterSpeed: "1/500",
        iso: "200"
      },
      location: { lat: 0, lng: 0, name: "Mock Location" },
      collectionSlug: "mock"
    };
  });
  
  images.push(...mockPhotos);

  const collectionsMap = new Map<string, Collection>();
  images.forEach(img => {
    const slug = img.collectionSlug || "general";
    if (!collectionsMap.has(slug)) {
      collectionsMap.set(slug, {
        id: `col-${slug}`,
        title: slug.charAt(0).toUpperCase() + slug.slice(1),
        slug: slug,
        description: `Collection: ${slug}`,
        images: []
      });
    }
    collectionsMap.get(slug)?.images.push(img);
  });

  return { images, collections: Array.from(collectionsMap.values()) };
}
